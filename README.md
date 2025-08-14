# Lighthouse Sitemap Analyzer

A TypeScript application that automatically analyzes all pages from a website sitemap using Google Lighthouse. It generates performance, accessibility, SEO, and best practices reports for both desktop and mobile devices.

## Features

- Automatically fetches and parses XML sitemaps
- Runs Lighthouse analysis on all discovered URLs
- Generates reports for both desktop and mobile devices
- Organizes reports in structured folders by page
- Creates a summary JSON file with all scores

## Installation

```bash
pnpm install
cp .env.example .env
```

Edit the `.env` file and set your sitemap URL:
```
SITEMAP_URL=https://your-website.com/sitemap.xml
```

## Usage

Run the analyzer:
```bash
pnpm tsx index.ts
```

## Output Structure

Reports are saved in the `reports/` directory with the following structure:

```
reports/
└── your-site.com-YYYY-MM-DD/
    ├── home/
    │   ├── desktop-lighthouse.json
    │   ├── desktop-lighthouse.html
    │   ├── mobile-lighthouse.json
    │   └── mobile-lighthouse.html
    ├── about/
    │   ├── desktop-lighthouse.json
    │   └── mobile-lighthouse.html
    ├── ...other pages.../
    └── recap.json
```

- Each page gets its own folder named after the URL path
- Desktop and mobile reports are generated separately
- `recap.json` contains a summary of all scores

## TODO

- **Add concurrency**: Implement multiple browser instances on different ports to enable parallel Lighthouse analysis without conflicts
- **Error handling**: Better retry mechanisms for failed analyses
- **Progress indicator**: Show current progress during analysis (create a REST API to track scraping progress)
- **More analytics**: Currently only uses Google Lighthouse but could include additional details (404 pages, broken links, etc.)

## Requirements

- Node.js 18+
- pnpm
- Chrome/Chromium (automatically handled by Puppeteer)
