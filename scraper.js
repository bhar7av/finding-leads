import puppeteer from 'puppeteer';
import fs from 'fs';
import path from 'path';
import axios from 'axios';

// Helper to crawl a business website and try to extract email addresses
export async function crawlWebsiteForEmail(websiteUrl, log = console.log) {
  if (!websiteUrl || websiteUrl.includes('google.com') || websiteUrl.includes('facebook.com') || websiteUrl.includes('instagram.com')) {
    return null;
  }

  // Normalize URL
  let targetUrl = websiteUrl.trim();
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = 'http://' + targetUrl;
  }

  log(`🔗 Deep Crawling Website: ${targetUrl}...`);

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
  };

  try {
    // Fetch homepage
    const response = await axios.get(targetUrl, { 
      headers, 
      timeout: 6000, 
      validateStatus: () => true 
    });

    if (response.status >= 400) {
      log(`⚠️ Received HTTP ${response.status} from ${targetUrl}`);
    }

    const html = response.data;
    if (typeof html !== 'string') return null;

    // Search for emails on the homepage
    let emails = findEmailsInText(html);

    if (emails && emails.length > 0) {
      log(`📧 Found email(s) on homepage: ${emails.join(', ')}`);
      return emails[0]; // Return the first email found
    }

    // If no email on homepage, search for "contact" or "about" pages
    log(`🔍 No email on homepage. Searching for contact pages...`);
    const contactPageUrl = findContactPageLink(html, targetUrl);

    if (contactPageUrl) {
      log(`🔗 Found Contact Page link: ${contactPageUrl}. Crawling...`);
      const contactResponse = await axios.get(contactPageUrl, { 
        headers, 
        timeout: 5000,
        validateStatus: () => true
      });
      
      const contactHtml = contactResponse.data;
      if (typeof contactHtml === 'string') {
        const contactEmails = findEmailsInText(contactHtml);
        if (contactEmails && contactEmails.length > 0) {
          log(`📧 Found email(s) on contact page: ${contactEmails.join(', ')}`);
          return contactEmails[0];
        }
      }
    }

    log(`ℹ️ No contact emails found on the website.`);
    return null;
  } catch (error) {
    log(`⚠️ Error crawling website ${targetUrl}: ${error.message}`);
    return null;
  }
}

// Regex matching to extract emails from raw HTML text
function findEmailsInText(text) {
  // Regex to match typical email addresses
  const emailRegex = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10})/gi;
  const matches = text.match(emailRegex) || [];
  
  // Filter out static asset noise like .png, .jpg, wix, etc.
  const badExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.css', '.js', 'example.com', 'wixpress.com', 'sentry.io'];
  const uniqueEmails = Array.from(new Set(matches.map(email => email.toLowerCase())))
    .filter(email => !badExtensions.some(ext => email.endsWith(ext) || email.includes(ext)));
    
  return uniqueEmails;
}

// Helper to search HTML for links containing keywords (contact, about, etc.)
function findContactPageLink(html, baseUrl) {
  // Basic absolute URL parsing helper
  const makeAbsolute = (link, base) => {
    try {
      return new URL(link, base).href;
    } catch {
      return null;
    }
  };

  const hrefRegex = /href="([^"]+)"/gi;
  let match;
  const links = [];

  while ((match = hrefRegex.exec(html)) !== null) {
    links.push(match[1]);
  }

  // Keywords to match
  const keywords = ['contact', 'about', 'reach-us', 'support', 'info', 'get-in-touch'];

  for (const link of links) {
    const isMatched = keywords.some(keyword => link.toLowerCase().includes(keyword));
    if (isMatched) {
      const absoluteUrl = makeAbsolute(link, baseUrl);
      if (absoluteUrl && absoluteUrl.startsWith(baseUrl.replace(/^(https?:\/\/)?(www\.)?/, ''))) {
        return absoluteUrl;
      }
    }
  }

  return null;
}

// Main Google Maps Puppeteer scraper
export async function scrapeLeads(searchQuery, maxLeads = 10, log = console.log) {
  log(`🤖 Starting scraper for: "${searchQuery}" (Limit: ${maxLeads} leads)...`);
  
  const browser = await puppeteer.launch({
    headless: "new",
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });
  
  const page = await browser.newPage();
  
  // Set window size for Google Maps layout
  await page.setViewport({ width: 1200, height: 800 });
  
  const results = [];
  
  try {
    const searchUrl = `https://www.google.com/maps/search/${encodeURIComponent(searchQuery)}`;
    log(`🗺️ Navigating to Google Maps search page...`);
    
    await page.goto(searchUrl, { waitUntil: 'networkidle2', timeout: 30000 });
    
    log(`⏳ Waiting for map listings to load...`);
    
    // Check if result elements appear on page
    const listSelector = 'a[href*="/maps/place/"]';
    try {
      await page.waitForSelector(listSelector, { timeout: 15000 });
    } catch {
      log('⚠️ Could not find place listings on standard selectors. Searching alternative wrappers...');
    }

    log(`📜 Scrolling sidebar to discover up to ${maxLeads} businesses...`);
    
    // Google Maps lists results inside a scrollable feed container. Let's find it and scroll down.
    await page.evaluate(async (limit) => {
      // Find the feed scrollable div (typically has role="feed" or list style)
      const feed = document.querySelector('div[role="feed"]') || document.querySelector('div[style*="overflow-y"]');
      if (!feed) return;
      
      let lastHeight = feed.scrollHeight;
      let scrollAttempts = 0;
      
      while (scrollAttempts < 15) {
        feed.scrollBy(0, 1000);
        await new Promise(resolve => setTimeout(resolve, 1500));
        
        // Break early if we have loaded enough elements
        const items = document.querySelectorAll('a[href*="/maps/place/"]');
        if (items.length >= limit) break;
        
        const newHeight = feed.scrollHeight;
        if (newHeight === lastHeight) {
          scrollAttempts++;
        } else {
          scrollAttempts = 0;
          lastHeight = newHeight;
        }
      }
    }, maxLeads);

    log(`⚙️ Extracting business details...`);
    
    // Extract basic details from DOM
    const rawLeads = await page.evaluate(() => {
      const listItems = Array.from(document.querySelectorAll('a[href*="/maps/place/"]'));
      const items = [];
      
      listItems.forEach(el => {
        const name = el.getAttribute('aria-label') || '';
        
        // Find container card element containing this listing
        let card = el.parentElement;
        while (card && !card.innerText.includes(name)) {
          card = card.parentElement;
        }
        
        const textContent = card ? card.innerText : '';
        
        // Try to find rating stars
        let rating = null;
        const ratingSpan = card ? card.querySelector('span[aria-label*="stars"]') : null;
        if (ratingSpan) {
          const match = ratingSpan.getAttribute('aria-label').match(/([0-9.]+)\s*stars/i);
          if (match) rating = parseFloat(match[1]);
        }

        // Try to find website URL
        let website = null;
        if (card) {
          const links = Array.from(card.querySelectorAll('a'));
          const extLink = links.find(l => {
            const href = l.getAttribute('href') || '';
            return href && !href.includes('google.com') && !href.includes('maps/place');
          });
          if (extLink) website = extLink.getAttribute('href');
        }

        // Try to extract phone number using regex on card text
        let phone = null;
        const phoneRegex = /(\+?\d{1,4}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4,6}/g;
        const matches = textContent.match(phoneRegex);
        if (matches && matches.length > 0) {
          phone = matches[0];
        }

        // Try to extract address (usually lines after name)
        let address = '';
        if (textContent) {
          const lines = textContent.split('\n').map(l => l.trim()).filter(Boolean);
          // Simple heuristic: second or third line that looks like an address
          const addressLines = lines.filter(l => l.includes(',') || /\d+/.test(l) || l.includes('Rd') || l.includes('St') || l.includes('Ave'));
          if (addressLines.length > 0) {
            address = addressLines[0];
          }
        }

        if (name && !items.some(i => i.name === name)) {
          items.push({
            name,
            website,
            phone,
            rating,
            address,
            rawText: textContent
          });
        }
      });
      
      return items;
    });

    log(`✅ Discovered ${rawLeads.length} unique candidates!`);
    const slicedLeads = rawLeads.slice(0, maxLeads);
    
    // Dynamic deep crawling step to find emails
    for (let i = 0; i < slicedLeads.length; i++) {
      const lead = slicedLeads[i];
      const indexStr = `[${i + 1}/${slicedLeads.length}]`;
      log(`\n${indexStr} Processing: "${lead.name}"...`);
      
      // Default metadata
      lead.id = `lead-${Date.now()}-${i}`;
      lead.status = 'Scraped';
      lead.email = '';
      lead.websiteDesc = `A professional business offering services in the local area.`;
      
      // Dynamic category assignment based on search query / niche
      const qLower = query.toLowerCase();
      let category = 'Coaching & Academics';
      if (qLower.includes('tutor') || qLower.includes('tuition')) {
        category = 'Private Tutors';
      } else if (qLower.includes('school') || qLower.includes('daycare') || qLower.includes('preschool') || qLower.includes('kindergarten')) {
        category = 'Schools & Preschools';
      } else if (qLower.includes('ielts') || qLower.includes('visa') || qLower.includes('abroad') || qLower.includes('immigration')) {
        category = 'Study Abroad / IELTS';
      } else if (qLower.includes('ias') || qLower.includes('kas') || qLower.includes('upsc') || qLower.includes('civil')) {
        category = 'IAS / Civil Services';
      } else if (qLower.includes('hotel') || qLower.includes('resort') || qLower.includes('stay') || qLower.includes('lodge') || qLower.includes('houseboat')) {
        category = 'Hotels & Tourism';
      } else if (qLower.includes('dentist') || qLower.includes('clinic') || qLower.includes('doctor') || qLower.includes('hospital') || qLower.includes('aesthetic')) {
        category = 'Medical & Aesthetics';
      } else if (qLower.includes('coaching') || qLower.includes('academy') || qLower.includes('institute') || qLower.includes('center')) {
        category = 'Coaching & Academics';
      } else {
        category = 'Other Services';
      }
      lead.category = category;
      
      if (lead.website) {
        log(`🌐 Website detected: ${lead.website}`);
        const email = await crawlWebsiteForEmail(lead.website, log);
        if (email) {
          lead.email = email;
          lead.status = 'Email Found';
        }
      } else {
        log(`⚠️ No website listed on Google Maps.`);
      }
      
      results.push(lead);
    }
    
    // Read existing leads to merge them
    const filePath = path.resolve('leads.json');
    let existingLeads = [];
    if (fs.existsSync(filePath)) {
      try {
        existingLeads = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      } catch {
        existingLeads = [];
      }
    }
    
    // Merge new leads with existing (deduplicating by name)
    const mergedLeads = [...results];
    existingLeads.forEach(existing => {
      if (!mergedLeads.some(n => n.name === existing.name)) {
        mergedLeads.push(existing);
      }
    });

    fs.writeFileSync(filePath, JSON.stringify(mergedLeads, null, 2));
    log(`\n📁 Saved/Merged all leads successfully inside leads.json!`);
    
  } catch (error) {
    log(`❌ Critical error during scraping: ${error.message}`);
    console.error(error);
  } finally {
    await browser.close();
    log(`🔌 Scraper browser closed.`);
  }
  
  return results;
}
