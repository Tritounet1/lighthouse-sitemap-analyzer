export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  delayMs: number = 1000
): Promise<T> {
  let lastError: Error;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;
      console.warn(`⚠️ Attempt ${attempt}/${maxRetries} failed: ${lastError.message}`);
      
      if (attempt < maxRetries) {
        await sleep(delayMs * attempt); // Exponential backoff
      }
    }
  }
  
  throw lastError!;
}

export async function parseSitemap(sitemapUrl: string): Promise<string[]> {  
  try {
    const response = await fetch(sitemapUrl);
    if (!response.ok) {
      throw new Error(`Erreur HTTP: ${response.status}`);
    }
    
    const xmlContent = await response.text();
    
    const urlMatches = xmlContent.match(/<loc>(.*?)<\/loc>/g);
    
    if (!urlMatches) {
      console.error("❌ No URLs found in sitemap");
      return [];
    }
    
    const urls = urlMatches.map(match => 
      match.replace(/<\/?loc>/g, '').trim()
    );
    
    console.log(`${urls.length} urls finds.`);
    return urls;
  } catch (error) {
    console.error("❌ Error while to retrieve the sitemap:", error);
    return [];
  }
}