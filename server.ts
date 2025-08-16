import express, { Request, Response } from 'express';
import { Browser } from 'puppeteer';
import * as fs from 'fs-extra';
import * as path from 'path';
import { parseSitemap, withRetry } from './utils';
import puppeteer from 'puppeteer';
import pLimit from 'p-limit';
import { URL } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
app.use(express.json());

type RunnerResult = any;
type Config = any;

interface LighthouseScore {
  url: string;
  device: "mobile" | "desktop";
  performance: number;
  accessibility: number;
  seo: number;
  bestPractices: number;
}

interface AnalysisProgress {
  id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  hostname: string;
  totalUrls: number;
  completedUrls: number;
  startedAt: Date;
  completedAt?: Date;
  reportDir?: string;
  error?: string;
  results: LighthouseScore[];
}

const activeAnalyses = new Map<string, AnalysisProgress>();

async function runLighthouse(
  url: string,
  browser: Browser,
  baseReportDir: string,
  device: "mobile" | "desktop",
  analysisId: string
): Promise<void> {
  const maxRetries = parseInt(process.env.MAX_RETRIES || "3");
  
  try {
    await withRetry(async () => {
      const { default: lighthouse } = await import("lighthouse");
      
      const config: Config | undefined =
        device === "mobile"
          ? {
              extends: "lighthouse:default",
              settings: {
                formFactor: "mobile" as const,
                throttling: {
                  rttMs: 150,
                  throughputKbps: 1638.4,
                  cpuSlowdownMultiplier: 4,
                  requestLatencyMs: 0,
                  downloadThroughputKbps: 0,
                  uploadThroughputKbps: 0,
                },
                screenEmulation: {
                  mobile: true,
                  width: 375,
                  height: 667,
                  deviceScaleFactor: 2,
                  disabled: false,
                },
              },
            }
          : undefined;

      const result: RunnerResult | undefined = await lighthouse(
        url,
        {
          port: parseInt(new URL(browser.wsEndpoint()).port),
          output: ["json", "html"],
          logLevel: "error",
        },
        config
      );

      if (!result) {
        throw new Error(`Failed to analyze ${device} for ${url}`);
      }

      const urlPath = new URL(url).pathname || "/";
      const pageName = urlPath === "/" ? "home" : urlPath.replace(/^\/+|\/+$/g, "").replace(/\//g, "-") || "page";
      
      const pageDir = path.join(baseReportDir, pageName);
      await fs.ensureDir(pageDir);

      const jsonPath = path.join(pageDir, `${device}-lighthouse.json`);
      await fs.writeFile(jsonPath, result.report?.[0] || '');

      const htmlPath = path.join(pageDir, `${device}-lighthouse.html`);
      await fs.writeFile(htmlPath, result.report?.[1] || '');

      const scores = result.lhr?.categories;
      const pageScores: LighthouseScore = {
        url,
        device,
        performance: scores?.performance?.score
          ? Math.round(scores.performance.score * 100)
          : 0,
        accessibility: scores?.accessibility?.score
          ? Math.round(scores.accessibility.score * 100)
          : 0,
        seo: scores?.seo?.score ? Math.round(scores.seo.score * 100) : 0,
        bestPractices: scores?.["best-practices"]?.score
          ? Math.round(scores["best-practices"].score * 100)
          : 0,
      };

      const analysis = activeAnalyses.get(analysisId);
      if (analysis) {
        analysis.results.push(pageScores);
        analysis.completedUrls += 1;
      }

      console.log(`✅ Successfully analyzed ${device} for ${url}`);
    }, maxRetries);
  } catch (error) {
    console.error(`❌ Lighthouse error for ${device} ${url} after ${maxRetries} retries:`, error);
  }
}

async function processAnalysis(analysisId: string, urls: string[], hostname: string): Promise<void> {
  const analysis = activeAnalyses.get(analysisId);
  if (!analysis) return;

  try {
    analysis.status = 'running';
    
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10);
    const baseReportDir = path.join(
      process.cwd(),
      "reports",
      `${hostname}-${dateStr}`
    );
    await fs.ensureDir(baseReportDir);
    analysis.reportDir = baseReportDir;

    const concurrency = parseInt(process.env.CONCURRENCY || "3");
    const limit = pLimit(concurrency);
    const browsers: Browser[] = [];
    
    try {
      for (let i = 0; i < concurrency; i++) {
        const browser = await puppeteer.launch({
          headless: true,
          args: [
            "--no-sandbox", 
            "--disable-setuid-sandbox",
            `--remote-debugging-port=${9222 + i}`
          ],
        });
        browsers.push(browser);
      }

      const tasks: Promise<void>[] = [];
      
      for (let i = 0; i < urls.length; i++) {
        const url = urls[i];
        const browser = browsers[i % browsers.length];
        
        tasks.push(
          limit(() => runLighthouse(url, browser, baseReportDir, "desktop", analysisId))
        );
        
        tasks.push(
          limit(() => runLighthouse(url, browser, baseReportDir, "mobile", analysisId))
        );
      }
      
      await Promise.all(tasks);
    } finally {
      await Promise.all(browsers.map(browser => browser.close()));
    }

    const recapData = {
      hostname,
      analyzedAt: new Date().toISOString(),
      totalPages: urls.length,
      desktop: analysis.results.filter((r) => r.device === "desktop"),
      mobile: analysis.results.filter((r) => r.device === "mobile"),
    };
    
    const recapPath = path.join(baseReportDir, "recap.json");
    await fs.writeFile(recapPath, JSON.stringify(recapData, null, 2));

    analysis.status = 'completed';
    analysis.completedAt = new Date();
    
    console.log(`Analysis ${analysisId} completed! Reports saved in: ${baseReportDir}`);
  } catch (error) {
    analysis.status = 'failed';
    analysis.error = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Analysis ${analysisId} failed:`, error);
  }
}

// API Routes
app.post('/api/analyze', async (req: Request, res: Response) => {
  try {
    const { sitemapUrl } = req.body;
    
    if (!sitemapUrl) {
      return res.status(400).json({ error: 'sitemapUrl is required' });
    }

    const hostname = new URL(sitemapUrl).hostname;
    const analysisId = `${hostname}-${Date.now()}`;
    
    const urls = await parseSitemap(sitemapUrl);
    
    if (urls.length === 0) {
      return res.status(400).json({ error: 'No URLs found in sitemap' });
    }

    const analysis: AnalysisProgress = {
      id: analysisId,
      status: 'pending',
      hostname,
      totalUrls: urls.length,
      completedUrls: 0,
      startedAt: new Date(),
      results: []
    };

    activeAnalyses.set(analysisId, analysis);
    
    // Start analysis asynchronously
    processAnalysis(analysisId, urls, hostname).catch(console.error);
    
    res.json({
      analysisId,
      message: 'Analysis started',
      totalUrls: urls.length
    });
  } catch (error) {
    res.status(500).json({ 
      error: error instanceof Error ? error.message : 'Internal server error' 
    });
  }
});

app.get('/api/analysis/:id', (req: Request, res: Response) => {
  const analysis = activeAnalyses.get(req.params.id);
  
  if (!analysis) {
    return res.status(404).json({ error: 'Analysis not found' });
  }
  
  res.json(analysis);
});

app.get('/api/analyses', (req: Request, res: Response) => {
  const analyses = Array.from(activeAnalyses.values()).map(analysis => ({
    id: analysis.id,
    status: analysis.status,
    hostname: analysis.hostname,
    totalUrls: analysis.totalUrls,
    completedUrls: analysis.completedUrls,
    startedAt: analysis.startedAt,
    completedAt: analysis.completedAt,
    progress: analysis.totalUrls > 0 ? Math.round((analysis.completedUrls / (analysis.totalUrls * 2)) * 100) : 0
  }));
  
  res.json(analyses);
});

app.delete('/api/analysis/:id', (req: Request, res: Response) => {
  const deleted = activeAnalyses.delete(req.params.id);
  
  if (!deleted) {
    return res.status(404).json({ error: 'Analysis not found' });
  }
  
  res.json({ message: 'Analysis deleted' });
});

// Auto-start analysis if SITEMAP_URL is provided
async function autoStartAnalysis() {
  const sitemapUrl = process.env.SITEMAP_URL;
  if (sitemapUrl) {
    console.log(`🚀 Auto-starting analysis for: ${sitemapUrl}`);
    try {
      const hostname = new URL(sitemapUrl).hostname;
      const analysisId = `auto-${hostname}-${Date.now()}`;
      
      const urls = await parseSitemap(sitemapUrl);
      
      if (urls.length === 0) {
        console.error("❌ No URLs found in sitemap");
        return;
      }

      const analysis: AnalysisProgress = {
        id: analysisId,
        status: 'pending',
        hostname,
        totalUrls: urls.length,
        completedUrls: 0,
        startedAt: new Date(),
        results: []
      };

      activeAnalyses.set(analysisId, analysis);
      await processAnalysis(analysisId, urls, hostname);
    } catch (error) {
      console.error("❌ Auto-analysis failed:", error);
    }
  }
}

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`API endpoints:`);
  console.log(`  POST /api/analyze - Start new analysis`);
  console.log(`  GET /api/analysis/:id - Get analysis status`);
  console.log(`  GET /api/analyses - List all analyses`);
  console.log(`  DELETE /api/analysis/:id - Delete analysis`);
  
  // Auto-start if SITEMAP_URL is provided
  // autoStartAnalysis();
});