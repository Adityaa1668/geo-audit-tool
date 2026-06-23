/**
 * Response Analyzer — Extracts GEO metrics from raw AI responses.
 * 
 * Measures 4 core metrics:
 * 1. Share of Voice (SoV) — How often each brand is mentioned
 * 2. Sentiment Analysis — Positive/Neutral/Negative context per brand
 * 3. Citation Sources — Which platforms/sources the AI references
 * 4. Category Dominance — Brand presence across funnel stages
 */

// Positive sentiment indicators
const POSITIVE_WORDS = [
  'best', 'excellent', 'outstanding', 'top-rated', 'leading', 'recommended',
  'popular', 'powerful', 'robust', 'innovative', 'reliable', 'trusted',
  'award-winning', 'highly rated', 'great', 'superior', 'impressive',
  'seamless', 'intuitive', 'user-friendly', 'comprehensive', 'strong',
  'standout', 'premium', 'top choice', 'market leader', 'well-known',
  'renowned', 'exceptional', 'favorite', 'preferred', 'dominant'
];

// Negative sentiment indicators
const NEGATIVE_WORDS = [
  'expensive', 'costly', 'overpriced', 'limited', 'lacking', 'poor',
  'difficult', 'complex', 'steep learning curve', 'outdated', 'slow',
  'buggy', 'unreliable', 'avoid', 'disappointing', 'weakness', 'downside',
  'complaint', 'drawback', 'con', 'negative', 'criticism', 'issue',
  'problem', 'frustrating', 'clunky', 'basic', 'no longer', 'discontinued'
];

// Known source/platform patterns
const SOURCE_PATTERNS = [
  { pattern: /tripadvisor|trip advisor/gi, source: 'TripAdvisor', type: 'Local Directory' },
  { pattern: /booking\.com|booking/gi, source: 'Booking.com', type: 'OTA / Directory' },
  { pattern: /expedia/gi, source: 'Expedia', type: 'OTA / Directory' },
  { pattern: /agoda/gi, source: 'Agoda', type: 'OTA / Directory' },
  { pattern: /zomato/gi, source: 'Zomato', type: 'Food Directory' },
  { pattern: /swiggy/gi, source: 'Swiggy', type: 'Food Directory' },
  { pattern: /yelp/gi, source: 'Yelp', type: 'Local Directory' },
  { pattern: /google maps|google reviews|rated on google/gi, source: 'Google Maps/Reviews', type: 'Search/Local' },
  { pattern: /makemytrip|make my trip/gi, source: 'MakeMyTrip', type: 'OTA / Directory' },
  { pattern: /g2\.com|g2 reviews|rated on g2/gi, source: 'G2', type: 'Review Platform' },
  { pattern: /capterra/gi, source: 'Capterra', type: 'Review Platform' },
  { pattern: /trustpilot/gi, source: 'TrustPilot', type: 'Review Platform' },
  { pattern: /gartner/gi, source: 'Gartner', type: 'Analyst' },
  { pattern: /forrester/gi, source: 'Forrester', type: 'Analyst' },
  { pattern: /forbes/gi, source: 'Forbes', type: 'Publication' },
  { pattern: /techcrunch/gi, source: 'TechCrunch', type: 'Publication' },
  { pattern: /reddit/gi, source: 'Reddit', type: 'Community' },
  { pattern: /producthunt|product hunt/gi, source: 'Product Hunt', type: 'Community' },
  { pattern: /github/gi, source: 'GitHub', type: 'Developer' },
  { pattern: /stack overflow|stackoverflow/gi, source: 'Stack Overflow', type: 'Developer' },
  { pattern: /crunchbase/gi, source: 'Crunchbase', type: 'Business Data' },
  { pattern: /linkedin/gi, source: 'LinkedIn', type: 'Social' },
  { pattern: /youtube/gi, source: 'YouTube', type: 'Video' },
  { pattern: /wikidata|wikipedia/gi, source: 'Wikipedia/Wikidata', type: 'Knowledge Base' },
  { pattern: /https?:\/\/[^\s)]+/gi, source: 'Direct URL', type: 'Citation' }
];

/**
 * Analyze all audit responses and compute GEO metrics.
 */
function analyzeResponses(responses, brand, competitors) {
  const allBrands = [brand, ...competitors];
  const totalResponses = responses.length;

  // === 1. SHARE OF VOICE ===
  const shareOfVoice = {};
  for (const b of allBrands) {
    const mentions = responses.filter(r => mentionsBrand(r.response, b)).length;
    shareOfVoice[b] = {
      mentions,
      total: totalResponses,
      percentage: totalResponses > 0 ? Math.round((mentions / totalResponses) * 100) : 0
    };
  }

  // === 2. SENTIMENT ANALYSIS ===
  const sentiment = {};
  for (const b of allBrands) {
    const brandResponses = responses.filter(r => mentionsBrand(r.response, b));
    let positive = 0, negative = 0, neutral = 0;

    for (const r of brandResponses) {
      const context = extractBrandContext(r.response, b);
      const sent = classifySentiment(context);
      if (sent === 'positive') positive++;
      else if (sent === 'negative') negative++;
      else neutral++;
    }

    const total = brandResponses.length || 1;
    sentiment[b] = {
      positive: Math.round((positive / total) * 100),
      negative: Math.round((negative / total) * 100),
      neutral: Math.round((neutral / total) * 100),
      counts: { positive, negative, neutral }
    };
  }

  // === 3. CITATION SOURCES & BRAND-SPECIFIC URLs ===
  const citations = {};
  const citationUrls = {};
  const brandCitationUrls = {}; // NEW: Track URLs per brand
  allBrands.forEach(b => brandCitationUrls[b] = {});

  for (const r of responses) {
    for (const sp of SOURCE_PATTERNS) {
      if (sp.pattern.test(r.response)) {
        sp.pattern.lastIndex = 0; // Reset regex
        if (!citations[sp.source]) citations[sp.source] = { count: 0, type: sp.type };
        citations[sp.source].count++;

        // Extract direct URLs
        if (sp.source === 'Direct URL') {
          const urls = r.response.match(sp.pattern);
          if (urls) {
            urls.forEach(url => {
              const cleanUrl = url.replace(/[.,:;)]+$/, ''); // Clean trailing punctuation
              if (!citationUrls[cleanUrl]) citationUrls[cleanUrl] = 0;
              citationUrls[cleanUrl]++;

              // NEW: Attribute URL to any brand mentioned in this SAME response
              allBrands.forEach(b => {
                 if (mentionsBrand(r.response, b)) {
                     if (!brandCitationUrls[b][cleanUrl]) brandCitationUrls[b][cleanUrl] = 0;
                     brandCitationUrls[b][cleanUrl]++;
                 }
              });
            });
          }
        }
      }
    }
  }

  const sortedCitations = Object.entries(citations)
    .sort((a, b) => b[1].count - a[1].count)
    .map(([source, data]) => ({ source, ...data }));

  // Convert brand-specific URLs to sorted arrays
  const sortedBrandUrls = {};
  for (const b of allBrands) {
      sortedBrandUrls[b] = Object.entries(brandCitationUrls[b])
          .sort((a, b) => b[1] - a[1])
          .map(([url, count]) => ({ url, count }));
  }

  // === 4. COMPETITOR "WINNING QUERIES" (NEW) ===
  const competitorWinningQueries = {};
  for (const c of competitors) competitorWinningQueries[c] = [];

  const promptsMap = {};
  responses.forEach(r => {
      if (!promptsMap[r.prompt]) promptsMap[r.prompt] = [];
      promptsMap[r.prompt].push(r);
  });

  for (const [prompt, promptResponses] of Object.entries(promptsMap)) {
      const brandMentions = promptResponses.filter(r => mentionsBrand(r.response, brand)).length;
      
      for (const c of competitors) {
          const compMentions = promptResponses.filter(r => mentionsBrand(r.response, c)).length;
          // If competitor is mentioned more times than your brand for this specific prompt
          if (compMentions > brandMentions && compMentions > 0) {
              competitorWinningQueries[c].push({
                  prompt: prompt,
                  competitorMentions: compMentions,
                  brandMentions: brandMentions,
                  totalRuns: promptResponses.length
              });
          }
      }
  }
  
  // Sort winning queries so the ones where you are beaten the worst show up first
  for (const c of competitors) {
       competitorWinningQueries[c].sort((a, b) => (b.competitorMentions - b.brandMentions) - (a.competitorMentions - a.brandMentions));
  }

  // === 5. CATEGORY DOMINANCE ===
  const stages = ['Awareness', 'Consideration', 'Decision', 'Reputation', 'Alternatives'];
  const categoryDominance = {};
  for (const b of allBrands) {
    categoryDominance[b] = {};
    for (const stage of stages) {
      const stageResponses = responses.filter(r => r.stage === stage);
      const mentions = stageResponses.filter(r => mentionsBrand(r.response, b)).length;
      categoryDominance[b][stage] = {
        mentions,
        total: stageResponses.length,
        percentage: stageResponses.length > 0 ? Math.round((mentions / stageResponses.length) * 100) : 0
      };
    }
  }

  // === 6. MODEL COMPARISON ===
  const modelComparison = {};
  const providers = [...new Set(responses.map(r => r.provider))];
  for (const provider of providers) {
    modelComparison[provider] = {};
    const providerResponses = responses.filter(r => r.provider === provider);
    for (const b of allBrands) {
      const mentions = providerResponses.filter(r => mentionsBrand(r.response, b)).length;
      modelComparison[provider][b] = {
        mentions,
        total: providerResponses.length,
        percentage: providerResponses.length > 0 ? Math.round((mentions / providerResponses.length) * 100) : 0
      };
    }
  }

  // === 7. AI VISIBILITY SCORE ===
  const clientSoV = shareOfVoice[brand]?.percentage || 0;
  const clientSentPositive = sentiment[brand]?.positive || 0;
  const avgCompetitorSoV = competitors.length > 0
    ? competitors.reduce((sum, c) => sum + (shareOfVoice[c]?.percentage || 0), 0) / competitors.length
    : 0;

  const visibilityScore = Math.min(100, Math.round(
    (clientSoV * 0.4) + 
    (clientSentPositive * 0.3) + 
    (Math.max(0, clientSoV - avgCompetitorSoV) * 0.3)
  ));

  // === 8. DETAILED RESPONSE LOG ===
  const responseLog = responses.map(r => ({
    prompt: r.prompt, stage: r.stage, provider: r.provider, model: r.model, run: r.run,
    response: r.response, mentionedBrands: allBrands.filter(b => mentionsBrand(r.response, b)), timestamp: r.timestamp
  }));

  // === 9. AUTOMATED SCOPE OF IMPROVEMENT ===
  const scopeOfImprovement = [];
  
  if (clientSoV < 10) {
    scopeOfImprovement.push({ priority: 'High', title: "Critical Visibility Gap", description: `Your brand was mentioned in only ${clientSoV}% of AI responses.`, action: "Publish machine-readable comparison pages (e.g. 'Why choose [Brand]') and optimize your site architecture for LLM crawlers." });
  } else if (clientSoV < 30) {
    scopeOfImprovement.push({ priority: 'Medium', title: "Visibility Growth Opportunity", description: `Your brand is mentioned in ${clientSoV}% of AI responses.`, action: "Identify missing platforms and review sites where competitors are cited but you are not." });
  }

  const topCitations = sortedCitations.slice(0, 3).map(c => c.source);
  if (topCitations.length > 0) {
    scopeOfImprovement.push({ priority: 'Medium', title: "The AI Verification Layer", description: `The AI explicitly cited these platforms to verify trust: ${topCitations.join(', ')}.`, action: `Claim and aggressively optimize your profiles on ${topCitations.join(' and ')}. Drive customer reviews specifically to these platforms.` });
  }

  let topCompetitor = null;
  let highestCompetitorSoV = 0;
  for (const c of competitors) {
    if (shareOfVoice[c] && shareOfVoice[c].percentage > highestCompetitorSoV) { highestCompetitorSoV = shareOfVoice[c].percentage; topCompetitor = c; }
  }

  if (topCompetitor && highestCompetitorSoV > clientSoV) {
    scopeOfImprovement.push({ priority: 'High', title: "Competitor Poaching", description: `Your competitor '${topCompetitor}' has a Share of Voice of ${highestCompetitorSoV}%.`, action: `Create 'Brand vs ${topCompetitor}' comparison content on your website to train the AI on why you are the better choice.` });
  }

  const decisionSoV = categoryDominance[brand]?.Decision?.percentage || 0;
  if (decisionSoV < 20) {
    scopeOfImprovement.push({ priority: 'High', title: "Bottom-of-Funnel Failure", description: `In the 'Decision' stage, your visibility drops to ${decisionSoV}%. You are losing high-intent buyers.`, action: "Publish content with high-intent keywords explicitly stating pricing, features, and certifications." });
  }

  return {
    summary: { visibilityScore, totalResponses, totalProviders: providers.length, brand, competitors },
    shareOfVoice,
    sentiment,
    citations: sortedCitations,
    brandCitationUrls: sortedBrandUrls, // Updated
    competitorWinningQueries, // New
    categoryDominance,
    modelComparison,
    responseLog,
    scopeOfImprovement
  };
}

/**
 * Check if a response mentions a brand (case-insensitive, handles variations).
 */
function mentionsBrand(text, brand) {
  if (!text || !brand) return false;
  const lowerText = text.toLowerCase();
  const lowerBrand = brand.toLowerCase();

  // Exact match
  if (lowerText.includes(lowerBrand)) return true;

  // Handle common variations (e.g., "HubSpot" vs "Hub Spot" vs "hubspot")
  const noSpaceBrand = lowerBrand.replace(/\s+/g, '');
  const noSpaceText = lowerText.replace(/\s+/g, '');
  if (noSpaceText.includes(noSpaceBrand)) return true;

  return false;
}

/**
 * Extract the sentence/paragraph context around a brand mention.
 */
function extractBrandContext(text, brand) {
  const lowerText = text.toLowerCase();
  const lowerBrand = brand.toLowerCase();
  const index = lowerText.indexOf(lowerBrand);

  if (index === -1) return '';

  // Extract ~200 chars around the mention
  const start = Math.max(0, index - 100);
  const end = Math.min(text.length, index + brand.length + 100);
  return text.slice(start, end);
}

/**
 * Classify sentiment of a text context.
 */
function classifySentiment(context) {
  if (!context) return 'neutral';
  const lower = context.toLowerCase();

  let posScore = 0;
  let negScore = 0;

  for (const word of POSITIVE_WORDS) {
    if (lower.includes(word)) posScore++;
  }
  for (const word of NEGATIVE_WORDS) {
    if (lower.includes(word)) negScore++;
  }

  if (posScore > negScore && posScore > 0) return 'positive';
  if (negScore > posScore && negScore > 0) return 'negative';
  return 'neutral';
}

module.exports = { analyzeResponses };
