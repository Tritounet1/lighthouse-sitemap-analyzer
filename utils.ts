export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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