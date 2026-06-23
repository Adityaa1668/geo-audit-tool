const axios = require('axios');
const cheerio = require('cheerio');

async function auditWebsite(url) {
    if (!url.startsWith('http')) {
        url = 'https://' + url;
    }

    const results = {
        url,
        status: 'Success',
        score: 0,
        checks: {
            llmsTxt: false,
            schemaOrg: false,
            metaDescription: false,
            h1Tags: false
        },
        recommendations: []
    };

    try {
        // 1. Check for /llms.txt (The new standard for AI crawling)
        try {
            const llmsUrl = new URL('/llms.txt', url).href;
            const llmsRes = await axios.get(llmsUrl, { timeout: 3000 });
            if (llmsRes.status === 200) results.checks.llmsTxt = true;
        } catch (e) {
            results.recommendations.push({
                issue: "Missing /llms.txt file",
                fix: "Create an /llms.txt file at your root domain to provide a clean, markdown-based summary of your site specifically for AI bots."
            });
        }

        // 2. Fetch main page HTML
        const { data } = await axios.get(url, { 
            timeout: 5000,
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GEO-Audit-Bot/1.0)' }
        });
        const $ = cheerio.load(data);

        // 3. Check for Schema.org JSON-LD
        const schemaScripts = $('script[type="application/ld+json"]');
        if (schemaScripts.length > 0) {
            results.checks.schemaOrg = true;
        } else {
            results.recommendations.push({
                issue: "Missing Schema.org Markup",
                fix: "Implement JSON-LD Schema (e.g., Organization, Product, LocalBusiness) so LLMs can confidently extract your entity details."
            });
        }

        // 4. Check Meta Description
        const metaDesc = $('meta[name="description"]').attr('content');
        if (metaDesc && metaDesc.trim().length > 10) {
            results.checks.metaDescription = true;
        } else {
            results.recommendations.push({
                issue: "Weak or Missing Meta Description",
                fix: "Write a concise, keyword-rich meta description. AI models often use this as a fallback summary for your brand."
            });
        }

        // 5. Check semantic H1 Tags
        const h1s = $('h1');
        if (h1s.length > 0) {
            results.checks.h1Tags = true;
        } else {
            results.recommendations.push({
                issue: "Missing <h1> Tag",
                fix: "Ensure your homepage has a single <h1> tag that explicitly states what your brand does."
            });
        }

        // Calculate AI-Readiness Score
        let passed = Object.values(results.checks).filter(Boolean).length;
        results.score = Math.round((passed / 4) * 100);

        if (results.score === 100) {
            results.recommendations.push({
                issue: "Excellent Technical Foundation",
                fix: "Your site passes core technical checks. Focus entirely on off-page citations and content depth."
            });
        }

    } catch (error) {
        results.status = 'Failed';
        results.recommendations.push({
            issue: "Crawl Blocked or Failed",
            fix: `We couldn't crawl the site: ${error.message}. Ensure you aren't blocking standard bots via robots.txt or Cloudflare.`
        });
    }

    return results;
}

module.exports = { auditWebsite };
