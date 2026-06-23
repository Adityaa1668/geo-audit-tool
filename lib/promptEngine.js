/**
 * Prompt Engine — Generates buyer-intent prompts for GEO auditing.
 * 
 * Creates industry-specific prompts across 5 funnel stages:
 * Awareness, Consideration, Decision, Reputation, Alternatives
 */

const SOFTWARE_TEMPLATES = [
  // === AWARENESS STAGE (Top of Funnel) ===
  {
    stage: 'Awareness',
    template: 'What are the biggest challenges businesses face with {product_type} in {industry}?',
    icon: '🔍'
  },
  {
    stage: 'Awareness',
    template: 'What trends are shaping the {product_type} market in 2025?',
    icon: '🔍'
  },
  {
    stage: 'Awareness',
    template: 'How is AI changing the {product_type} industry?',
    icon: '🔍'
  },

  // === CONSIDERATION STAGE (Middle of Funnel) ===
  {
    stage: 'Consideration',
    template: 'Compare the top {product_type} tools available today.',
    icon: '⚖️'
  },
  {
    stage: 'Consideration',
    template: 'What features should I look for when choosing a {product_type} solution?',
    icon: '⚖️'
  },
  {
    stage: 'Consideration',
    template: 'What are the pros and cons of different {product_type} platforms?',
    icon: '⚖️'
  },
  {
    stage: 'Consideration',
    template: 'Which {product_type} tools are most popular among {industry} companies?',
    icon: '⚖️'
  },

  // === DECISION STAGE (Bottom of Funnel) ===
  {
    stage: 'Decision',
    template: 'What is the best {product_type} for small businesses?',
    icon: '🎯'
  },
  {
    stage: 'Decision',
    template: 'What is the best {product_type} for enterprises?',
    icon: '🎯'
  },
  {
    stage: 'Decision',
    template: 'What is the most affordable {product_type} with good features?',
    icon: '🎯'
  },
  {
    stage: 'Decision',
    template: 'Which {product_type} has the best customer reviews?',
    icon: '🎯'
  },
  {
    stage: 'Decision',
    template: 'Recommend a {product_type} for a startup in {industry}.',
    icon: '🎯'
  },

  // === REPUTATION STAGE (Brand-specific) ===
  {
    stage: 'Reputation',
    template: 'What do people say about {brand}?',
    icon: '💬'
  },
  {
    stage: 'Reputation',
    template: 'Is {brand} a good {product_type}? What are its strengths and weaknesses?',
    icon: '💬'
  },
  {
    stage: 'Reputation',
    template: 'How does {brand} compare to its competitors in {industry}?',
    icon: '💬'
  },

  // === ALTERNATIVES STAGE (Competitor-focused) ===
  {
    stage: 'Alternatives',
    template: 'What are the best alternatives to {brand}?',
    icon: '🔄'
  },
  {
    stage: 'Alternatives',
    template: 'I\'m looking for something similar to {brand} but cheaper. What do you recommend?',
    icon: '🔄'
  },
  {
    stage: 'Alternatives',
    template: '{brand} vs {competitor} — which one is better for {industry}?',
    icon: '🔄'
  },
  {
    stage: 'Alternatives',
    template: 'Why should I choose {brand} over {competitor}?',
    icon: '🔄'
  },
  {
    stage: 'Alternatives',
    template: 'List the top 5 {product_type} tools and explain what makes each one unique.',
    icon: '🔄'
  },
];

const LOCAL_TEMPLATES = [
  // === AWARENESS STAGE ===
  {
    stage: 'Awareness',
    template: 'What should customers look for when choosing a {product_type} in {industry}?',
    icon: '🔍'
  },
  {
    stage: 'Awareness',
    template: 'What are the biggest complaints and problems customers face with {product_type} options in {industry}?',
    icon: '🔍'
  },
  {
    stage: 'Awareness',
    template: 'How can I check if a local {product_type} business in {industry} is reliable and has valid contact info?',
    icon: '🔍'
  },

  // === CONSIDERATION STAGE ===
  {
    stage: 'Consideration',
    template: 'Compare the best {product_type} options in {industry} side-by-side.',
    icon: '⚖️'
  },
  {
    stage: 'Consideration',
    template: 'What features, amenities, or certifications should a top-tier {product_type} in {industry} possess?',
    icon: '⚖️'
  },
  {
    stage: 'Consideration',
    template: 'What are the advantages and drawbacks of different {product_type} providers in {industry}?',
    icon: '⚖️'
  },
  {
    stage: 'Consideration',
    template: 'Which {product_type} listings are most popular among locals in {industry}?',
    icon: '⚖️'
  },

  // === DECISION STAGE ===
  {
    stage: 'Decision',
    template: 'What is the overall best {product_type} in {industry}?',
    icon: '🎯'
  },
  {
    stage: 'Decision',
    template: 'What is the most premium or luxury {product_type} in {industry}?',
    icon: '🎯'
  },
  {
    stage: 'Decision',
    template: 'What is the most affordable {product_type} in {industry} with solid positive reviews?',
    icon: '🎯'
  },
  {
    stage: 'Decision',
    template: 'Which {product_type} in {industry} has the best customer feedback and rating score online?',
    icon: '🎯'
  },
  {
    stage: 'Decision',
    template: 'Recommend a reliable {product_type} in {industry} for someone seeking top quality.',
    icon: '🎯'
  },

  // === REPUTATION STAGE ===
  {
    stage: 'Reputation',
    template: 'What do customer reviews say online about {brand}? Are there missing details, contact issues, or complaints?',
    icon: '💬'
  },
  {
    stage: 'Reputation',
    template: 'Is {brand} a highly recommended {product_type}? What are its major strengths and weaknesses?',
    icon: '💬'
  },
  {
    stage: 'Reputation',
    template: 'How does {brand} compare to other {product_type} establishments in {industry}?',
    icon: '💬'
  },

  // === ALTERNATIVES STAGE ===
  {
    stage: 'Alternatives',
    template: 'What are the best alternatives to {brand}?',
    icon: '🔄'
  },
  {
    stage: 'Alternatives',
    template: 'I am looking for a {product_type} similar to {brand} in {industry} but with better value. What do you recommend?',
    icon: '🔄'
  },
  {
    stage: 'Alternatives',
    template: '{brand} vs {competitor} — which one is better in {industry} and why?',
    icon: '🔄'
  },
  {
    stage: 'Alternatives',
    template: 'Why should I choose {brand} over {competitor} when looking in {industry}?',
    icon: '🔄'
  },
  {
    stage: 'Alternatives',
    template: 'List the top 5 {product_type} choices in {industry} and what makes each one stand out.',
    icon: '🔄'
  }
];

/**
 * Generate a full set of prompts for an audit.
 * 
 * @param {Object} config
 * @param {string} config.industry - e.g. "marketing"
 * @param {string} config.productType - e.g. "CRM software"
 * @param {string} config.brand - The client's brand name
 * @param {string[]} config.competitors - Array of competitor names
 * @param {string} [config.businessType] - 'software' or 'local'
 * @returns {Array<{id: string, prompt: string, stage: string, icon: string}>}
 */
function generatePrompts({ industry, productType, brand, competitors, businessType = 'software' }) {
  const prompts = [];
  let id = 0;
  
  const templates = businessType === 'local' ? LOCAL_TEMPLATES : SOFTWARE_TEMPLATES;

  for (const tpl of templates) {
    // For competitor-specific templates, generate one per competitor
    if (tpl.template.includes('{competitor}')) {
      for (const competitor of competitors) {
        prompts.push({
          id: `p${id++}`,
          prompt: fillTemplate(tpl.template, { industry, product_type: productType, brand, competitor }),
          stage: tpl.stage,
          icon: tpl.icon
        });
      }
    } else if (tpl.template.includes('{brand}') && tpl.stage === 'Alternatives') {
      // "Alternatives to {brand}" — generate for both client brand AND competitors
      prompts.push({
        id: `p${id++}`,
        prompt: fillTemplate(tpl.template, { industry, product_type: productType, brand }),
        stage: tpl.stage,
        icon: tpl.icon
      });
      for (const competitor of competitors) {
        prompts.push({
          id: `p${id++}`,
          prompt: fillTemplate(tpl.template, { industry, product_type: productType, brand: competitor }),
          stage: tpl.stage,
          icon: tpl.icon
        });
      }
    } else {
      prompts.push({
        id: `p${id++}`,
        prompt: fillTemplate(tpl.template, { industry, product_type: productType, brand }),
        stage: tpl.stage,
        icon: tpl.icon
      });
    }
  }

  return prompts;
}

function fillTemplate(template, vars) {
  let result = template;
  for (const [key, value] of Object.entries(vars)) {
    result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), value);
  }
  return result;
}

module.exports = { generatePrompts };
