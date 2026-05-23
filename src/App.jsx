import React, { useState, useEffect, useRef } from 'react';
import { 
  Radar, Table, Settings, Send, MessageSquare, Trash2, 
  Globe, Phone, MapPin, Star, Sparkles, RefreshCw, 
  CheckCircle, AlertTriangle, Cpu, Save, Terminal, 
  X, Search, Mail, ExternalLink, ShieldCheck
} from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

export default function App() {
  // Tabs & Views
  const [activeTab, setActiveTab] = useState('leads'); // 'leads' | 'settings'
  const [leads, setLeads] = useState([]);
  const [selectedLead, setSelectedLead] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'Scraped' | 'Email Found' | 'Drafted' | 'Sent'
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [campaign, setCampaign] = useState('webdev'); // 'webdev' | 'tutornest'

  // Scraper Controls
  const [query, setQuery] = useState('coaching center');
  const [location, setLocation] = useState('Jammu');
  const [limit, setLimit] = useState(6);
  const [scraping, setScraping] = useState(false);
  const [logs, setLogs] = useState([
    { time: new Date().toLocaleTimeString(), text: '🖥️ System Ready. LeadFlow AI initialized.' }
  ]);

  // Settings
  const [settings, setSettings] = useState({
    OPENAI_API_KEY: '',
    EMAIL_USER: '',
    EMAIL_APP_PASSWORD: '',
    hasOpenAiKey: false,
    hasSmtpConfig: false
  });
  const [saveStatus, setSaveStatus] = useState('');

  // AI & Email Composer State
  const [generatingAi, setGeneratingAi] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [customSubject, setCustomSubject] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [customPrompt, setCustomPrompt] = useState('');
  const [showPromptOverride, setShowPromptOverride] = useState(false);

  const consoleEndRef = useRef(null);

  // Load initial data
  useEffect(() => {
    fetchLeads();
    fetchSettings();
  }, []);

  // Scroll console logs to bottom when updated
  useEffect(() => {
    if (consoleEndRef.current) {
      consoleEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  // Set default composer text when selected lead changes
  useEffect(() => {
    if (selectedLead) {
      setEmailInput(selectedLead.email || '');
      setPhoneInput(selectedLead.phone || '');
      setCustomSubject(`Quick question regarding ${selectedLead.name}`);
      setCustomBody(selectedLead.emailDraft || '');
    } else {
      setEmailInput('');
      setPhoneInput('');
      setCustomSubject('');
      setCustomBody('');
    }
  }, [selectedLead]);

  const fetchLeads = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/leads`);
      if (res.ok) {
        const data = await res.json();
        setLeads(data);
      }
    } catch (err) {
      console.error('Error fetching leads:', err.message);
    }
  };

  const getLeadCategory = (lead) => {
    if (lead.category) return lead.category;
    
    // Heuristic for older leads
    const nameLower = lead.name.toLowerCase();
    if (nameLower.includes('resort') || nameLower.includes('hotel') || nameLower.includes('taj') || nameLower.includes('houseboat') || nameLower.includes('stay')) {
      return 'Hotels & Tourism';
    } else if (nameLower.includes('school') || nameLower.includes('preschool') || nameLower.includes('daycare') || nameLower.includes('kindergarten') || nameLower.includes('dps') || nameLower.includes('public')) {
      return 'Schools & Preschools';
    } else if (nameLower.includes('tutor') || nameLower.includes('tuition')) {
      return 'Private Tutors';
    } else if (nameLower.includes('ielts') || nameLower.includes('visa') || nameLower.includes('abroad')) {
      return 'Study Abroad / IELTS';
    } else if (nameLower.includes('ias') || nameLower.includes('kas') || nameLower.includes('civil') || nameLower.includes('officer')) {
      return 'IAS / Civil Services';
    } else if (nameLower.includes('coaching') || nameLower.includes('academy') || nameLower.includes('classes') || nameLower.includes('learning')) {
      return 'Coaching & Academics';
    }
    return 'Other Services';
  };

  const fetchSettings = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/settings`);
      if (res.ok) {
        const data = await res.json();
        setSettings(data);
      }
    } catch (err) {
      console.error('Error fetching settings:', err.message);
    }
  };

  const saveSettings = async (e) => {
    e.preventDefault();
    setSaveStatus('saving');
    try {
      const res = await fetch(`${API_BASE}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      if (res.ok) {
        setSaveStatus('success');
        fetchSettings();
        setTimeout(() => setSaveStatus(''), 3000);
      } else {
        setSaveStatus('error');
      }
    } catch (err) {
      console.error('Error saving settings:', err);
      setSaveStatus('error');
    }
  };

  // Triggers the Google Maps Puppeteer scraper & crawls sites for emails
  const startScraping = () => {
    if (scraping) return;
    
    setScraping(true);
    setLogs([
      { time: new Date().toLocaleTimeString(), text: `🚀 Initializing automatic lead pipeline for "${query} in ${location}"...` }
    ]);

    // Open Server-Sent Events stream
    const eventSource = new EventSource(`${API_BASE}/api/scrape?query=${encodeURIComponent(`${query} in ${location}`)}&limit=${limit}`);

    eventSource.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      if (data.type === 'log') {
        setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), text: data.message }]);
      } else if (data.type === 'complete') {
        eventSource.close();
        setScraping(false);
        setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), text: `🎉 Scan complete! Refreshed Leads list.` }]);
        fetchLeads();
      } else if (data.type === 'error') {
        eventSource.close();
        setScraping(false);
        setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), text: `❌ Scraper Error: ${data.error}` }]);
        fetchLeads();
      }
    };

    eventSource.onerror = (err) => {
      console.error('SSE Error:', err);
      eventSource.close();
      setScraping(false);
      setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), text: '❌ Connection to scraper lost.' }]);
      fetchLeads();
    };
  };

  // Generate personalized pitch via AI
  const generatePitch = async (leadId) => {
    setGeneratingAi(true);
    try {
      const res = await fetch(`${API_BASE}/api/generate-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          id: leadId,
          campaign: campaign,
          customPrompt: showPromptOverride && customPrompt ? customPrompt : undefined
        })
      });
      if (res.ok) {
        const updatedLead = await res.json();
        setCustomBody(updatedLead.emailDraft);
        
        // Update lead in main list
        setLeads(prev => prev.map(l => l.id === leadId ? updatedLead : l));
        // Update selected lead details
        setSelectedLead(updatedLead);
      }
    } catch (err) {
      console.error('Error generating AI pitch:', err);
      alert('AI Generation failed. Make sure your server is online.');
    } finally {
      setGeneratingAi(false);
    }
  };

  // Send email via Nodemailer
  const sendEmail = async () => {
    if (!emailInput) {
      alert('Please enter a target email address first!');
      return;
    }
    setSendingEmail(true);
    try {
      const res = await fetch(`${API_BASE}/api/send-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedLead.id,
          toEmail: emailInput,
          subject: customSubject,
          body: customBody
        })
      });
      if (res.ok) {
        const updatedLead = await res.json();
        setLeads(prev => prev.map(l => l.id === selectedLead.id ? updatedLead : l));
        setSelectedLead(updatedLead);
        alert(`✅ Outreach email successfully dispatched to ${emailInput}!`);
      } else {
        const errData = await res.json();
        alert(`❌ Send failed: ${errData.error || 'Check SMTP configurations.'}`);
      }
    } catch (err) {
      console.error('Error sending email:', err);
      alert('Network error while shooting email.');
    } finally {
      setSendingEmail(false);
    }
  };

  // Click handler to open WhatsApp with pre-filled AI pitch
  const sendWhatsApp = () => {
    const text = encodeURIComponent(customBody);
    const phoneDigits = phoneInput ? phoneInput.replace(/\D/g, '') : '';
    
    // Add +91 (India) country code if missing (Indian numbers are 10 digits)
    let formattedPhone = phoneDigits;
    if (formattedPhone.length === 10) {
      formattedPhone = '91' + formattedPhone;
    }
    
    if (!formattedPhone) {
      alert('Please enter a valid target contact number!');
      return;
    }
    
    // Auto-save the edited phone number/email/draft to the backend
    updateLeadDetails();
    
    const waUrl = `https://api.whatsapp.com/send?phone=${formattedPhone}&text=${text}`;
    window.open(waUrl, '_blank');
    
    // Mark status as drafted/in progress
    updateLeadStatus(selectedLead.id, 'Draft Generated');
  };

  const updateLeadDetails = async () => {
    if (!selectedLead) return;
    try {
      const res = await fetch(`${API_BASE}/api/leads/${selectedLead.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          email: emailInput, 
          phone: phoneInput,
          emailDraft: customBody
        })
      });
      if (res.ok) {
        const updated = await res.json();
        setLeads(prev => prev.map(l => l.id === selectedLead.id ? updated : l));
        setSelectedLead(updated);
      }
    } catch (err) {
      console.error('Error updating lead details:', err);
    }
  };

  const searchPhoneOnWeb = (leadName, leadAddress) => {
    const query = `${leadName} ${leadAddress || ''} contact number phone number`;
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    window.open(searchUrl, '_blank');
  };

  const updateLeadStatus = async (leadId, newStatus) => {
    try {
      const res = await fetch(`${API_BASE}/api/leads/${leadId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      if (res.ok) {
        const updated = await res.json();
        setLeads(prev => prev.map(l => l.id === leadId ? updated : l));
        if (selectedLead && selectedLead.id === leadId) {
          setSelectedLead(updated);
        }
      }
    } catch (err) {
      console.error('Error updating status:', err);
    }
  };

  const deleteLead = async (leadId) => {
    if (!confirm('Are you sure you want to remove this lead?')) return;
    try {
      const res = await fetch(`${API_BASE}/api/leads/${leadId}`, { method: 'DELETE' });
      if (res.ok) {
        setLeads(prev => prev.filter(l => l.id !== leadId));
        if (selectedLead && selectedLead.id === leadId) {
          setSelectedLead(null);
        }
      }
    } catch (err) {
      console.error('Error deleting lead:', err);
    }
  };

  // Helper: Filter leads by search bar + status badge tab + category tab
  const filteredLeads = leads.filter(l => {
    const matchesSearch = l.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          (l.website && l.website.toLowerCase().includes(searchQuery.toLowerCase())) ||
                          (l.email && l.email.toLowerCase().includes(searchQuery.toLowerCase()));
    
    // Status Filter
    let matchesStatus = true;
    if (statusFilter === 'Scraped') matchesStatus = l.status === 'Scraped';
    else if (statusFilter === 'Email Found') matchesStatus = !!(l.status === 'Email Found' || l.email);
    else if (statusFilter === 'Drafted') matchesStatus = l.status === 'Draft Generated';
    else if (statusFilter === 'Sent') matchesStatus = l.status === 'Sent';

    // Category Filter
    let matchesCategory = true;
    if (categoryFilter !== 'all') {
      matchesCategory = getLeadCategory(l) === categoryFilter;
    }

    return matchesSearch && matchesStatus && matchesCategory;
  });

  // Calculate Metrics
  const countTotal = leads.length;
  const countEmails = leads.filter(l => l.email).length;
  const countDrafts = leads.filter(l => l.status === 'Draft Generated').length;
  const countSent = leads.filter(l => l.status === 'Sent').length;

  return (
    <div className="dashboard-container">
      
      {/* 1. Header Area */}
      <header className="dashboard-header">
        <div className="header-logo-group">
          <div className={`logo-box ${scraping ? 'radar-scanning border-2' : ''}`}>
            <Radar className={`logo-icon ${scraping ? 'logo-spin' : ''}`} />
          </div>
          <div>
            <h1 className="logo-text glow-text">LeadFlow AI</h1>
            <p className="logo-subtitle">Automatic Lead Finder & Outreach Command Center</p>
          </div>
        </div>

        {/* Tab Buttons */}
        <div className="tabs-container">
          <button 
            onClick={() => setActiveTab('leads')}
            className={`tab-btn ${activeTab === 'leads' ? 'tab-btn-active' : 'tab-btn-inactive'}`}
          >
            <Table className="tab-icon" />
            Lead Directory
          </button>
          <button 
            onClick={() => setActiveTab('settings')}
            className={`tab-btn ${activeTab === 'settings' ? 'tab-btn-active' : 'tab-btn-inactive'}`}
          >
            <Settings className="tab-icon" />
            Outreach Credentials
          </button>
        </div>
      </header>

      {/* 2. Main Dashboard Layout Grid */}
      <div className="dashboard-grid">
        
        {/* Left Side: Scraper Console / Setup Wizard */}
        <aside className="sidebar-aside">
          
          {/* Panel A: Autonomous Scraper Radar */}
          <div className="glass-panel panel-padding">
            <div className="panel-title-group">
              <Cpu className="panel-title-icon text-indigo" />
              <h3>Autonomous Finder Radar</h3>
            </div>

            <div className="form-group-stack">
              <div className="control-group">
                <label className="input-label text-indigo-light">Active Campaign Profile</label>
                <select 
                  value={campaign} 
                  onChange={(e) => {
                    const selected = e.target.value;
                    setCampaign(selected);
                    if (selected === 'tutornest') {
                      setQuery('private tutor');
                    } else if (selected === 'tutornest_students') {
                      setQuery('school');
                    } else {
                      setQuery('coaching center');
                    }
                  }} 
                  className="form-input"
                  disabled={scraping}
                >
                  <option value="webdev">💼 Freelance Web Dev (Tutor Nest JK Cases)</option>
                  <option value="tutornest">🎓 Tutor Nest JK Onboarding (Recruit Tutors)</option>
                  <option value="tutornest_students">🏫 Tutor Nest JK Parents (Acquire Students)</option>
                </select>
              </div>

              <div className="control-group">
                <label className="input-label">Business Target (Niche)</label>
                <input 
                  type="text" 
                  value={query} 
                  onChange={(e) => setQuery(e.target.value)} 
                  placeholder="e.g. coaching center, dentist, gym"
                  className="form-input"
                  disabled={scraping}
                />
                <div className="flex-row gap-1 flex-wrap mt-2">
                  {['Coaching Center', 'IELTS Academy', 'IAS Academy', 'School', 'Hotel & Resort'].map(tag => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setQuery(tag)}
                      className="filter-badge-btn filter-badge-btn-inactive text-xs"
                      style={{ padding: '4px 8px', textTransform: 'none', fontSize: '10px', minHeight: 'unset' }}
                      disabled={scraping}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>

              <div className="control-group">
                <label className="input-label">Target Area (Location)</label>
                <input 
                  type="text" 
                  value={location} 
                  onChange={(e) => setLocation(e.target.value)} 
                  placeholder="e.g. Jammu, Srinagar, Delhi"
                  className="form-input"
                  disabled={scraping}
                />
                <div className="flex-row gap-1 flex-wrap mt-2">
                  {['Jammu', 'Srinagar', 'Udhampur', 'Anantnag'].map(tag => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setLocation(tag)}
                      className="filter-badge-btn filter-badge-btn-inactive text-xs"
                      style={{ padding: '4px 8px', textTransform: 'none', fontSize: '10px', minHeight: 'unset' }}
                      disabled={scraping}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>

              <div className="control-row">
                <div className="control-group flex-1">
                  <label className="input-label">Max Leads</label>
                  <select 
                    value={limit} 
                    onChange={(e) => setLimit(parseInt(e.target.value))} 
                    className="form-input"
                    disabled={scraping}
                  >
                    <option value={3}>3 Leads</option>
                    <option value={6}>6 Leads</option>
                    <option value={10}>10 Leads</option>
                    <option value={15}>15 Leads</option>
                  </select>
                </div>

                <button 
                  onClick={startScraping}
                  disabled={scraping || !query || !location}
                  className={`btn-primary flex-center gap-2 ${scraping ? 'btn-disabled' : ''}`}
                >
                  <Radar className={`btn-icon-small ${scraping ? 'btn-pulse' : ''}`} />
                  {scraping ? 'Scanning Maps...' : 'Activate Radar'}
                </button>
              </div>
            </div>
          </div>

          {/* Panel B: Live Robotic Console Logs */}
          <div className="glass-panel panel-padding flex-column flex-1 max-height-terminal">
            <div className="panel-title-group justify-between text-cyan">
              <div className="flex-center gap-2">
                <Terminal className="panel-title-icon" />
                <h3>Scraper Monitor</h3>
              </div>
              {scraping && (
                <span className="live-ping-container">
                  <span className="live-ping-ring"></span>
                  <span className="live-ping-core"></span>
                </span>
              )}
            </div>

            <div className="cli-console">
              {logs.map((log, idx) => (
                <div key={idx} className="cli-log">
                  <span className="cli-time">[{log.time}]</span>
                  <span>{log.text}</span>
                </div>
              ))}
              <div ref={consoleEndRef} />
            </div>
          </div>
        </aside>

        {/* Right Side: Primary Content Workspace */}
        <main className="main-content">
          
          {activeTab === 'leads' ? (
            <>
              {/* Tab 1: Lead Directory & Metrics */}
              <div className="metrics-grid">
                <div className="metric-card">
                  <div className="metric-info">
                    <span className="metric-label">Total Scraped</span>
                    <span className="metric-value">{countTotal}</span>
                  </div>
                  <div className="metric-icon-box bg-indigo-soft text-indigo">
                    <Radar className="metric-icon" />
                  </div>
                </div>

                <div className="metric-card">
                  <div className="metric-info">
                    <span className="metric-label">Emails Found</span>
                    <span className="metric-value text-emerald">{countEmails}</span>
                  </div>
                  <div className="metric-icon-box bg-emerald-soft text-emerald">
                    <Mail className="metric-icon" />
                  </div>
                </div>

                <div className="metric-card">
                  <div className="metric-info">
                    <span className="metric-label">AI Drafts Ready</span>
                    <span className="metric-value text-amber">{countDrafts}</span>
                  </div>
                  <div className="metric-icon-box bg-amber-soft text-amber">
                    <Sparkles className="metric-icon" />
                  </div>
                </div>

                <div className="metric-card">
                  <div className="metric-info">
                    <span className="metric-label">Outreach Sent</span>
                    <span className="metric-value text-sky">{countSent}</span>
                  </div>
                  <div className="metric-icon-box bg-sky-soft text-sky">
                    <CheckCircle className="metric-icon" />
                  </div>
                </div>
              </div>

              {/* Table Filter Operations */}
              <div className="filters-row flex-column gap-2" style={{ alignItems: 'stretch' }}>
                <div className="flex-row justify-between items-center gap-4 flex-wrap w-full">
                  <div className="search-wrapper flex-1" style={{ minWidth: '250px' }}>
                    <Search className="search-icon" />
                    <input 
                      type="text" 
                      placeholder="Search by name, site, or email..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="form-input"
                    />
                  </div>

                  <div className="badge-filters">
                    <span className="text-muted text-xs mr-2 font-semibold" style={{ opacity: 0.6 }}>Status:</span>
                    {['all', 'Scraped', 'Email Found', 'Drafted', 'Sent'].map(tab => (
                      <button
                        key={tab}
                        onClick={() => setStatusFilter(tab)}
                        className={`filter-badge-btn ${statusFilter === tab ? 'filter-badge-btn-active' : 'filter-badge-btn-inactive'}`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-row items-center gap-1.5 flex-wrap border-t border-glass pt-2 w-full">
                  <span className="text-muted text-xs mr-2 font-semibold" style={{ opacity: 0.6 }}>Category:</span>
                  {['all', 'Coaching & Academics', 'Study Abroad / IELTS', 'IAS / Civil Services', 'Schools & Preschools', 'Private Tutors', 'Hotels & Tourism', 'Medical & Aesthetics', 'Other Services'].map(cat => (
                    <button
                      key={cat}
                      onClick={() => setCategoryFilter(cat)}
                      className={`filter-badge-btn ${categoryFilter === cat ? 'filter-badge-btn-active' : 'filter-badge-btn-inactive'} text-xs`}
                      style={{ padding: '3px 8px', textTransform: 'none', fontSize: '10.5px', minHeight: 'unset' }}
                    >
                      {cat === 'all' ? 'All' : cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Leads Directory Grid/Table */}
              <div className="table-container">
                <div className="overflow-x">
                  {filteredLeads.length > 0 ? (
                    <table className="premium-table">
                      <thead>
                        <tr>
                          <th>Lead Name</th>
                          <th>Details & Location</th>
                          <th>Website & Email</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredLeads.map((lead) => (
                          <tr 
                            key={lead.id} 
                            onClick={() => setSelectedLead(lead)}
                          >
                            <td>
                              <div className="lead-name-cell">
                                <span className="lead-name-title">{lead.name}</span>
                                <div className="flex-row gap-1 items-center mt-1">
                                  <span className="badge" style={{ background: 'rgba(99, 102, 241, 0.1)', border: '1px solid rgba(99, 102, 241, 0.2)', color: '#a5b4fc', fontSize: '9px', padding: '2px 6px' }}>
                                    {getLeadCategory(lead)}
                                  </span>
                                  {lead.rating && (
                                    <div className="lead-rating-badge" style={{ marginTop: 0 }}>
                                      <Star className="star-icon" />
                                      <span>{lead.rating}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td>
                              <div className="lead-details-cell">
                                {lead.phone && (
                                  <span className="lead-detail-line">
                                    <Phone className="lead-detail-icon" /> {lead.phone}
                                  </span>
                                )}
                                {lead.address && (
                                  <span className="lead-detail-line truncate-address" title={lead.address}>
                                    <MapPin className="lead-detail-icon" /> {lead.address}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div className="lead-contact-cell">
                                {lead.website ? (
                                  <a 
                                    href={lead.website} 
                                    target="_blank" 
                                    rel="noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="lead-link truncate-address"
                                    title={lead.website}
                                  >
                                    <Globe className="lead-detail-icon" /> {lead.website.replace(/^(https?:\/\/)?(www\.)?/, '')} <ExternalLink className="btn-icon-micro" />
                                  </a>
                                ) : (
                                  <span className="text-muted italic text-xs">No site listed</span>
                                )}
                                {lead.email ? (
                                  <span className="email-text">
                                    <Mail className="lead-detail-icon" /> {lead.email}
                                  </span>
                                ) : (
                                  <span className="text-muted font-mono italic text-xs">Needs email</span>
                                )}
                              </div>
                            </td>
                            <td>
                              <span className={`badge ${
                                lead.status === 'Sent' ? 'badge-sent' :
                                lead.status === 'Draft Generated' ? 'badge-draft' :
                                lead.email ? 'badge-found' : 'badge-scraped'
                              }`}>
                                {lead.status === 'Draft Generated' ? 'Draft Ready' : lead.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="empty-state">
                      <div className="empty-icon-wrapper">
                        <Radar className="logo-spin" style={{ animationDuration: '8s' }} />
                      </div>
                      <p className="empty-title">No leads found in directory</p>
                      <span className="empty-subtitle">Activate the Autonomous Radar scan in the left panel to crawl local targets.</span>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* Tab 2: Settings Panel */
            <div className="settings-panel">
              <div className="settings-title-group">
                <ShieldCheck className="settings-icon text-indigo" />
                <div>
                  <h2 className="settings-title">Outreach Credentials Setup Wizard</h2>
                  <p className="settings-subtitle">Configure your API credentials and SMTP server safely. Saved variables update immediately.</p>
                </div>
              </div>

              <form onSubmit={saveSettings} className="form-group-stack">
                <div className="control-group">
                  <label className="input-label text-indigo-light">OpenAI API Key (AI Copywriter)</label>
                  <input 
                    type="password" 
                    value={settings.OPENAI_API_KEY} 
                    onChange={(e) => setSettings({...settings, OPENAI_API_KEY: e.target.value})} 
                    placeholder={settings.hasOpenAiKey ? "••••••••••••••••••••••••••••" : "sk-..."}
                    className="form-input font-mono"
                  />
                  <p className="input-helper">If blank, LeadFlow AI will automatically fall back to a high-quality local mockup generator so you can test outreach without spending credits!</p>
                </div>

                <div className="settings-grid">
                  <div className="control-group">
                    <label className="input-label text-indigo-light">Gmail SMTP Username (Your Email)</label>
                    <input 
                      type="email" 
                      value={settings.EMAIL_USER} 
                      onChange={(e) => setSettings({...settings, EMAIL_USER: e.target.value})} 
                      placeholder="username@gmail.com"
                      className="form-input font-mono"
                    />
                  </div>

                  <div className="control-group">
                    <label className="input-label text-indigo-light">Google App Password (16 Characters)</label>
                    <input 
                      type="password" 
                      value={settings.EMAIL_APP_PASSWORD} 
                      onChange={(e) => setSettings({...settings, EMAIL_APP_PASSWORD: e.target.value})} 
                      placeholder={settings.hasSmtpConfig ? "••••••••••••••••" : "xxxx xxxx xxxx xxxx"}
                      className="form-input font-mono"
                    />
                    <p className="input-helper">Do not enter your normal Gmail password. Generate an **App Password** inside Google Account Security &rarr; App Passwords.</p>
                  </div>
                </div>

                <div className="settings-actions-row">
                  <button 
                    type="submit" 
                    disabled={saveStatus === 'saving'}
                    className="btn-primary flex-center gap-2"
                  >
                    {saveStatus === 'saving' ? (
                      <>
                        <RefreshCw className="btn-icon-small animate-spin" />
                        Saving configurations...
                      </>
                    ) : (
                      <>
                        <Save className="btn-icon-small" />
                        Save configurations
                      </>
                    )}
                  </button>

                  {saveStatus === 'success' && (
                    <span className="status-indicator text-emerald animate-bounce">
                      <CheckCircle className="btn-icon-small" />
                      Configurations updated successfully!
                    </span>
                  )}
                  {saveStatus === 'error' && (
                    <span className="status-indicator text-rose">
                      <AlertTriangle className="btn-icon-small" />
                      Failed to write credentials.
                    </span>
                  )}
                </div>
              </form>
            </div>
          )}

        </main>
      </div>

      {/* 3. Immersive AI Outreach Composer Side-Drawer */}
      {selectedLead && (
        <div className="drawer-overlay" onClick={() => setSelectedLead(null)}>
          <div className="drawer-content" onClick={(e) => e.stopPropagation()}>
            
            {/* Drawer Header */}
            <div className="drawer-header-row">
              <div className="flex-column">
                <span className="drawer-subtitle">Client Workspace</span>
                <h2 className="drawer-title">{selectedLead.name}</h2>
              </div>
              <button 
                onClick={() => setSelectedLead(null)}
                className="btn-close-drawer"
              >
                <X className="btn-icon" />
              </button>
            </div>

            {/* Profile Card */}
            <div className="drawer-profile-card">
              <div className="profile-grid">
                <div>
                  <span className="profile-label">Rating</span>
                  <span className="profile-value text-amber flex-center gap-1 mt-1">
                    <Star className="star-icon fill-current" /> {selectedLead.rating || 'N/A'} (Google Maps)
                  </span>
                </div>
                <div>
                  <span className="profile-label">Phone</span>
                  <span className="profile-value flex-center gap-1 mt-1">
                    <Phone className="profile-icon text-indigo" /> {selectedLead.phone || 'Not listed'}
                  </span>
                </div>
                <div className="span-all-cols">
                  <span className="profile-label">Address</span>
                  <span className="profile-value flex-center gap-1 mt-1">
                    <MapPin className="profile-icon text-indigo" /> {selectedLead.address || 'Local area'}
                  </span>
                </div>
                {selectedLead.website && (
                  <div className="span-all-cols">
                    <span className="profile-label">Website</span>
                    <a 
                      href={selectedLead.website} 
                      target="_blank" 
                      rel="noreferrer" 
                      className="profile-link flex-center gap-1 mt-1"
                    >
                      <Globe className="profile-icon" /> {selectedLead.website} <ExternalLink className="btn-icon-micro" />
                    </a>
                  </div>
                )}
              </div>
            </div>

            {/* AI Generator Trigger */}
            <div className="flex-column gap-3">
              <div className="flex-row justify-between items-center">
                <span className="section-header text-indigo flex-center gap-1">
                  <Sparkles className="section-header-icon" /> 1. Generate Pitch
                </span>
                
                <button 
                  onClick={() => setShowPromptOverride(!showPromptOverride)}
                  className="btn-link-action"
                >
                  {showPromptOverride ? 'Hide Custom Instructions' : 'Custom AI Prompt Guidelines'}
                </button>
              </div>

              {showPromptOverride && (
                <div className="flex-column gap-2">
                  <textarea
                    rows={4}
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder="Provide specific guidelines to the AI. E.g. 'Keep it under 3 sentences, offer standard landing page designs, and quote ₹12,000 INR price fallback.'"
                    className="form-input font-mono text-xs"
                  />
                  <p className="input-helper">Leaving this blank uses LeadFlow's optimized Tutor Nest JK full-stack portfolio prompt.</p>
                </div>
              )}

              <button
                onClick={() => generatePitch(selectedLead.id)}
                disabled={generatingAi}
                className="btn-primary w-full py-3 flex-center gap-2 font-bold"
              >
                {generatingAi ? (
                  <>
                    <RefreshCw className="btn-icon animate-spin" />
                    AI Writer is polishing copy...
                  </>
                ) : (
                  <>
                    <Sparkles className="btn-icon" />
                    Generate Pitch with AI
                  </>
                )}
              </button>
            </div>

            {/* Email Target Configuration */}
            <div className="flex-column gap-4 border-t border-glass pt-5">
              <span className="section-header text-indigo flex-center gap-1">
                <Mail className="section-header-icon" /> 2. Review Outreach & Dispatch
              </span>

              <div className="form-group-stack">
                <div className="composer-grid-three" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                  <div className="control-group">
                    <label className="input-label">Target Contact Email</label>
                    <input 
                      type="email" 
                      value={emailInput} 
                      onChange={(e) => setEmailInput(e.target.value)} 
                      placeholder="e.g. contact@business.com"
                      className="form-input text-xs"
                    />
                  </div>

                  <div className="control-group">
                    <div className="flex-row justify-between items-center w-full" style={{ minHeight: '18px' }}>
                      <label className="input-label" style={{ marginBottom: 0 }}>Target Phone Number</label>
                      <button 
                        type="button" 
                        onClick={() => searchPhoneOnWeb(selectedLead.name, selectedLead.address)}
                        className="btn-link-action text-xs"
                        style={{ fontSize: '10px', textTransform: 'none', padding: '0 4px', display: 'inline-flex', alignItems: 'center', gap: '2px', minHeight: 'unset' }}
                        title="Search Google for this business's contact info"
                      >
                        🔍 Search Web
                      </button>
                    </div>
                    <div className="flex-row gap-1">
                      <input 
                        type="text" 
                        value={phoneInput} 
                        onChange={(e) => setPhoneInput(e.target.value)} 
                        placeholder="e.g. 99060XXXXX"
                        className="form-input text-xs flex-1"
                      />
                      <button 
                        type="button" 
                        onClick={updateLeadDetails}
                        className="btn-secondary"
                        style={{ padding: '4px 10px', fontSize: '11px', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 'unset' }}
                        title="Save changed contact details to local directory"
                      >
                        💾 Save
                      </button>
                    </div>
                  </div>

                  <div className="control-group">
                    <label className="input-label">Email Subject Header</label>
                    <input 
                      type="text" 
                      value={customSubject} 
                      onChange={(e) => setCustomSubject(e.target.value)} 
                      placeholder="Quick question"
                      className="form-input text-xs"
                    />
                  </div>
                </div>

                <div className="control-group">
                  <label className="input-label">Hyper-Personalized Message Draft</label>
                  <textarea 
                    rows={8}
                    value={customBody}
                    onChange={(e) => setCustomBody(e.target.value)}
                    placeholder="AI generated content will appear here. You can manually edit the copy freely."
                    className="form-input text-xs leading-relaxed"
                  />
                </div>
              </div>
            </div>

            {/* Dispatch Action Panel */}
            <div className="drawer-actions-row">
              <button
                onClick={sendEmail}
                disabled={sendingEmail || !customBody}
                className="btn-primary flex-1 py-medium flex-center gap-2 text-sm font-semibold"
              >
                {sendingEmail ? (
                  <>
                    <RefreshCw className="btn-icon animate-spin" />
                    Shooting email...
                  </>
                ) : (
                  <>
                    <Send className="btn-icon" />
                    Send via Email (SMTP)
                  </>
                )}
              </button>

              <button
                onClick={sendWhatsApp}
                disabled={!customBody}
                className="btn-whatsapp flex-1 py-medium flex-center gap-2 text-sm font-semibold"
              >
                <MessageSquare className="btn-icon" />
                Send via WhatsApp
              </button>

              <button
                onClick={() => deleteLead(selectedLead.id)}
                className="btn-secondary px-4 py-medium flex-center text-rose hover-bg-rose-dim"
                title="Remove Lead"
              >
                <Trash2 className="btn-icon" />
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
