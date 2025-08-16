- **Add concurrency**: Implement multiple browser instances on different ports to enable parallel Lighthouse analysis without conflicts
- **Error handling**: Better retry mechanisms for failed analyses
- **Progress indicator**: Show current progress during analysis (create a REST API to track scraping progress and to create a website analyze)

TODO After :

- **Frontend**: Add a frontend with auth system for connect user and let's them analyze they website.
- **More analytics**: Currently only uses Google Lighthouse but could include additional details (404 pages, broken links, etc.)