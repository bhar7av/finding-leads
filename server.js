import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { OpenAI } from 'openai';
import nodemailer from 'nodemailer';
import { scrapeLeads } from './scraper.js';

// Reload env
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

const LEADS_FILE = path.resolve('leads.json');

// Helper to read leads
function readLeads() {
  if (!fs.existsSync(LEADS_FILE)) {
    fs.writeFileSync(LEADS_FILE, JSON.stringify([], null, 2));
    return [];
  }
  try {
    const raw = fs.readFileSync(LEADS_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (error) {
    console.error('Error reading leads:', error.message);
    return [];
  }
}

// Helper to write leads
function writeLeads(leads) {
  fs.writeFileSync(LEADS_FILE, JSON.stringify(leads, null, 2));
}

// 1. GET /api/leads
app.get('/api/leads', (req, res) => {
  res.json(readLeads());
});

// 2. PUT /api/leads/:id
app.put('/api/leads/:id', (req, res) => {
  const { id } = req.params;
  const updatedData = req.body;
  const leads = readLeads();
  
  const index = leads.findIndex(l => l.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Lead not found' });
  }
  
  leads[index] = { ...leads[index], ...updatedData };
  writeLeads(leads);
  res.json(leads[index]);
});

// 3. DELETE /api/leads/:id
app.delete('/api/leads/:id', (req, res) => {
  const { id } = req.params;
  const leads = readLeads();
  
  const filtered = leads.filter(l => l.id !== id);
  writeLeads(filtered);
  res.json({ success: true, message: 'Lead deleted successfully' });
});

// 4. GET /api/settings
app.get('/api/settings', (req, res) => {
  // Return masked configurations
  dotenv.config();
  res.json({
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ? '••••••••••••••••' + process.env.OPENAI_API_KEY.slice(-4) : '',
    EMAIL_USER: process.env.EMAIL_USER || '',
    EMAIL_APP_PASSWORD: process.env.EMAIL_APP_PASSWORD ? '••••••••••••••••' : '',
    hasOpenAiKey: !!process.env.OPENAI_API_KEY,
    hasSmtpConfig: !!(process.env.EMAIL_USER && process.env.EMAIL_APP_PASSWORD)
  });
});

// 5. POST /api/settings
app.post('/api/settings', (req, res) => {
  const { OPENAI_API_KEY, EMAIL_USER, EMAIL_APP_PASSWORD } = req.body;
  
  try {
    const envPath = path.resolve('.env');
    let envContent = '';
    
    if (fs.existsSync(envPath)) {
      envContent = fs.readFileSync(envPath, 'utf-8');
    }
    
    // Parse env content to update values
    const lines = envContent.split('\n');
    const newLines = [];
    
    const keys = {
      PORT: '5000',
      OPENAI_API_KEY: OPENAI_API_KEY || '',
      EMAIL_USER: EMAIL_USER || '',
      EMAIL_APP_PASSWORD: EMAIL_APP_PASSWORD || ''
    };
    
    const matchedKeys = new Set();
    
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        newLines.push(line);
        continue;
      }
      
      const equalIndex = trimmed.indexOf('=');
      if (equalIndex === -1) {
        newLines.push(line);
        continue;
      }
      
      const key = trimmed.slice(0, equalIndex).trim();
      if (key in keys) {
        // If they provided a masked value, keep the original process.env value
        let val = keys[key];
        if (val.startsWith('••••')) {
          val = process.env[key] || '';
        }
        newLines.push(`${key}=${val}`);
        matchedKeys.add(key);
      } else {
        newLines.push(line);
      }
    }
    
    // Add any missing keys
    for (const key in keys) {
      if (!matchedKeys.has(key)) {
        let val = keys[key];
        if (val.startsWith('••••')) {
          val = process.env[key] || '';
        }
        newLines.push(`${key}=${val}`);
      }
    }
    
    fs.writeFileSync(envPath, newLines.join('\n'));
    
    // Reload dotenv
    dotenv.config();
    
    res.json({ success: true, message: 'Settings saved and applied successfully' });
  } catch (error) {
    res.status(500).json({ error: `Failed to save settings: ${error.message}` });
  }
});

// 6. GET /api/scrape - SSE Log Streaming Scraper
app.get('/api/scrape', async (req, res) => {
  const { query, limit } = req.query;
  const maxLeads = parseInt(limit) || 10;
  
  if (!query) {
    return res.status(400).json({ error: 'Query parameter is required' });
  }

  // Setup Server-Sent Events headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const logToClient = (msg) => {
    res.write(`data: ${JSON.stringify({ type: 'log', message: msg })}\n\n`);
  };

  try {
    logToClient(`🚀 Initializing background scan for "${query}"...`);
    const results = await scrapeLeads(query, maxLeads, logToClient);
    
    logToClient(`🎉 Scraping & Crawling complete! Processed ${results.length} leads.`);
    res.write(`data: ${JSON.stringify({ type: 'complete', leads: results })}\n\n`);
  } catch (error) {
    logToClient(`❌ Fatal process error: ${error.message}`);
    res.write(`data: ${JSON.stringify({ type: 'error', error: error.message })}\n\n`);
  } finally {
    res.end();
  }
});

// 7. POST /api/generate-email
app.post('/api/generate-email', async (req, res) => {
  const { id, campaign, customPrompt } = req.body;
  const leads = readLeads();
  
  const index = leads.findIndex(l => l.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Lead not found' });
  }
  
  const lead = leads[index];
  const activeCampaign = campaign || 'webdev';
  
  try {
    dotenv.config();
    const apiKey = process.env.OPENAI_API_KEY;
    
    let emailContent = '';
    
    if (apiKey && apiKey.trim() !== '') {
      const openai = new OpenAI({ apiKey });
      
      let defaultPrompt = '';
      if (activeCampaign === 'tutornest') {
        defaultPrompt = `
          You are a hiring coordinator and community manager for "Tutor Nest JK" (tutornestjk.com), the largest home tutor booking network in Jammu & Kashmir.
          Write a short, engaging, and professional recruitment outreach email inviting a local teacher/tutor to register on the platform.
          The first sentence MUST be a genuine, highly-specific compliment based on their teaching profile: "${lead.name}" and location: "${lead.address || 'Jammu & Kashmir'}". Reference their star ratings if available (${lead.rating ? `they have an excellent ${lead.rating}/5 rating` : ''}).
          
          The body of the message should:
          1. Keep it brief. Explain that Tutor Nest JK connects verified home tutors with parents looking for private tuitions in Jammu & Srinagar. Registering is 100% free and helps tutors get direct student bookings.
          2. Ask a simple call to action: if they'd be open to a 5-minute WhatsApp chat to get their profile set up, or if they would like to register directly on the portal at tutornestjk.com/become-tutor.
          
          Format constraints:
          - Write ONLY the body copy. Do NOT write "Subject:", do NOT write subject lines, no bracket placeholders (like [My Name]). Sign off simply as "Tutor Nest JK Team".
          - Write in an encouraging, friendly, and local J&K tone. Avoid corporate jargon.
          
          Tutor info:
          Name: ${lead.name}
          Phone: ${lead.phone || 'Not listed'}
          Address: ${lead.address || 'Local area'}
        `;
      } else if (activeCampaign === 'tutornest_students') {
        defaultPrompt = `
          You are a student care manager at "Tutor Nest JK" (tutornestjk.com), J&K's largest verified home tutor network.
          Write a friendly, short, and highly helpful email to a local school administrator, preschool director, or parent community representative at "${lead.name}" proposing a partnership or free tuition demo class offer for their parents and student community.
          The first sentence MUST be a genuine, highly-specific compliment referencing their school/academy: "${lead.name}" located at "${lead.address || 'Jammu & Kashmir'}".
          
          The body of the message should:
          1. Keep it extremely brief and high-value. Explain that Tutor Nest JK connects background-checked, verified private home tutors (subjects like Mathematics, Science, CBSE prep) with local parents in Jammu & Srinagar.
          2. Invite their parents/students to try a free 1-hour home demo class by posting their tuition requirement in under 2 minutes at tutornestjk.com/post-requirement.
          3. Ask a simple call to action: if they can share this free resource with their parent group/newsletter, or if they'd be open to a quick 5-minute phone call to see how we can assist their students.
          
          Format constraints:
          - Write ONLY the body copy. Do NOT write "Subject:", do NOT write subject lines, no bracket placeholders (like [My Name]). Sign off simply as "Tutor Nest JK Team".
          - Tone: Warm, helpful, locally-focused on J&K education.
          
          School info:
          Name: ${lead.name}
          Phone: ${lead.phone || 'Not listed'}
          Address: ${lead.address || 'Local area'}
        `;
      } else {
        defaultPrompt = `
          You are a highly talented professional freelance full-stack developer in India.
          Write a short, compelling, and conversational cold outreach email.
          The first sentence MUST be a genuine, highly-specific compliment based on their business profile: "${lead.name}" and description: "${lead.websiteDesc || 'A prominent local establishment'}". Reference their ratings/reputation if available (${lead.rating ? `they have a solid ${lead.rating}/5 rating` : ''}).
          
          The body of the message should:
          1. Keep it brief. Connect your message to the fact you recently built a premium booking, custom admin dashboard, and tutor-scheduling portal for Tutor Nest JK (a prominent local home tuition platform: tutornestjk.com), and you want to offer them similar state-of-the-art software capabilities (mobile dashboard, landing page, lead capture).
          2. Ask a simple call to action: if they'd be open to a quick 10-minute chat or WhatsApp text this week to look at a custom design mockup you are drafting for them.
          
          Format constraints:
          - Write ONLY the body copy. Do NOT write "Subject:", do NOT write subject lines, no bracket placeholders (like [My Name]). Sign off simply as "Bhargav".
          - Do not sound robotic or use corporate jargon like "leverage synergies" or "cutting-edge paradigms". Write like a helpful freelance engineer.
          
          Business info:
          Name: ${lead.name}
          Phone: ${lead.phone || 'Not listed'}
          Address: ${lead.address || 'Local area'}
        `;
      }
      
      const systemPrompt = customPrompt || defaultPrompt;
      
      const response = await openai.chat.completions.create({
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: systemPrompt }],
        temperature: 0.7,
      });
      
      emailContent = response.choices[0].message.content.trim();
    } else {
      // High-quality local fallback copywriter generators
      const ratingText = lead.rating ? ` (I noticed your excellent ${lead.rating}/5 stars on Google!)` : '';
      const phoneSection = lead.phone ? ` or call you at ${lead.phone}` : '';
      
      if (activeCampaign === 'tutornest') {
        emailContent = `Hi ${lead.name},\n\nI was looking through professional educators in the area and came across your tutoring profile${ratingText}. The home tuition services you are providing look absolutely exceptional.\n\nI wanted to personally reach out and invite you to join Tutor Nest JK (tutornestjk.com)—J&K's largest online student connection network. We are currently helping parents in Jammu and Srinagar find verified home tutors for all academic classes.\n\nBy registering on our network, you can get direct class bookings and student inquiries tailored to your local tutoring area. Registration is 100% free.\n\nWould you be open to a quick 5-minute chat${phoneSection} to get your profile set up, or would you like to register directly at tutornestjk.com/become-tutor?\n\nBest regards,\nTutor Nest JK Team`;
      } else if (activeCampaign === 'tutornest_students') {
        emailContent = `Hi Team at ${lead.name},\n\nI was looking at the excellent educational environment you've built at ${lead.name} for J&K students. The standard of learning and guidance you provide is inspiring.\n\nI'm reaching out from Tutor Nest JK (tutornestjk.com)—J&K's largest network of verified, background-checked home tutors. As the academic session progresses, many parents in the community ask for qualified private home tutors to support their children's studies (CBSE/State Board prep in Math, Science, English, etc.).\n\nWe provide verified home tutors right to the student's door, and we offer a free 1-hour demo session. Parents can easily post their tuition requirements in under 2 minutes at: tutornestjk.com/post-requirement.\n\nWould you be open to a quick 5-minute chat${phoneSection} to see if we can share this free demo class opportunity with your parent community or newsletter?\n\nBest regards,\nTutor Nest JK Student Support`;
      } else {
        emailContent = `Hi Team at ${lead.name},\n\nI was looking through local businesses in the area and came across your profile${ratingText}. The reputation and work you are doing in the community looks absolutely fantastic.\n\nI'm a full-stack engineer and I recently finished building a custom web portal, booking system, and mobile dashboard for Tutor Nest JK (tutornestjk.com)—J&K's largest local home tuition platform. Given your strong presence, I'd love to help you build a state-of-the-art custom website, client-intake dashboard, or automated scheduling app to streamline your bookings and grab more local customers.\n\nWould you be open to a quick 10-minute chat${phoneSection} sometime this week to check out a free design mockup I'm building for you?\n\nBest regards,\nBhargav\nFull-Stack Developer`;
      }
    }
    
    // Update lead with draft
    leads[index].emailDraft = emailContent;
    leads[index].status = 'Draft Generated';
    writeLeads(leads);
    
    res.json(leads[index]);
  } catch (error) {
    res.status(500).json({ error: `AI Generation failed: ${error.message}` });
  }
});

// 8. POST /api/send-email
app.post('/api/send-email', async (req, res) => {
  const { id, toEmail, subject, body } = req.body;
  const leads = readLeads();
  
  const index = leads.findIndex(l => l.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Lead not found' });
  }
  
  try {
    dotenv.config();
    const user = process.env.EMAIL_USER;
    const pass = process.env.EMAIL_APP_PASSWORD;
    
    if (!user || !pass) {
      return res.status(400).json({ error: 'SMTP configurations are missing in Settings!' });
    }
    
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass }
    });
    
    const mailOptions = {
      from: user,
      to: toEmail,
      subject: subject || `Quick question regarding ${leads[index].name}`,
      text: body
    };
    
    await transporter.sendMail(mailOptions);
    
    leads[index].status = 'Sent';
    leads[index].sentAt = new Date().toISOString();
    leads[index].email = toEmail; // Update if changed manually
    writeLeads(leads);
    
    res.json(leads[index]);
  } catch (error) {
    res.status(500).json({ error: `SMTP Send failed: ${error.message}` });
  }
});

// Serve frontend in production (optional, since Vite handles dev, but good for completeness)
const clientBuildPath = path.resolve('dist');
if (fs.existsSync(clientBuildPath)) {
  app.use(express.static(clientBuildPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientBuildPath, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`📡 LeadFlow AI Server listening on http://localhost:${PORT}`);
});
