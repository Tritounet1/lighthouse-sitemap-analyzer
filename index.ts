import puppeteer, { Browser } from "puppeteer";
import * as fs from "fs-extra";
import * as path from "path";
import { URL } from "url";
import { parseSitemap } from "./utils";
import dotenv from 'dotenv'

dotenv.config();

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

const lighthouseResults: LighthouseScore[] = [];

async function runLighthouse(
  url: string,
  browser: Browser,
  baseReportDir: string,
  device: "mobile" | "desktop"
): Promise<void> {
  try {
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
      console.error(`❌ Failed to analyze ${device} for ${url}`);
      return;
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

    lighthouseResults.push(pageScores);
  } catch (error) {
    console.error(`❌ Lighthouse error for ${device} ${url}:`, error);
  }
}

async function processQueue(urls: string[], hostname: string): Promise<string> {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10); // YYYY-MM-DD
  const baseReportDir = path.join(
    process.cwd(),
    "reports",
    `${hostname}-${dateStr}`
  );
  await fs.ensureDir(baseReportDir);

  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  
  try {
    for (const url of urls) {
      await runLighthouse(url, browser, baseReportDir, "desktop");
      await runLighthouse(url, browser, baseReportDir, "mobile");
    }
  } finally {
    await browser.close();
  }
  
  return baseReportDir;
}

async function main() {
  const sitemapUrl = process.env.SITEMAP_URL || "";
  if (sitemapUrl === "") {
    console.error("❌ No sitemap url provided");
    return;
  }

  const hostname = new URL(sitemapUrl).hostname;

  try {
    const urls = await parseSitemap(sitemapUrl);

    if (urls.length === 0) {
      console.error("❌ No URLs found in sitemap");
      return;
    }

    const baseReportDir = await processQueue(urls, hostname);

    const recapData = {
      hostname,
      analyzedAt: new Date().toISOString(),
      totalPages: urls.length,
      desktop: lighthouseResults.filter((r) => r.device === "desktop"),
      mobile: lighthouseResults.filter((r) => r.device === "mobile"),
    };
    
    const recapPath = path.join(baseReportDir, "recap.json");
    await fs.writeFile(recapPath, JSON.stringify(recapData, null, 2));
    
    console.log(`Analysis completed! Reports saved in: ${baseReportDir}`);
    console.log(`Total pages: ${urls.length}, Total reports: ${lighthouseResults.length}`);
  } catch (error) {
    console.error("❌ Main process error:", error);
  }
}

main();
