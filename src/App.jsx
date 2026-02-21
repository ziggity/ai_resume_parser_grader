import React, { useState, useEffect, useMemo } from 'react';
import { 
 Users, UserPlus, Settings, ChevronRight, 
 Trash2, Loader2, FileText, CheckCircle2,
 AlertCircle, BarChart3, Database,
 Sparkles, Briefcase
} from 'lucide-react';
import { 
 initializeApp 
} from 'firebase/app';
import { 
 getAuth, signInWithCustomToken, signInAnonymously, onAuthStateChanged 
} from 'firebase/auth';
import { 
 getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot 
} from 'firebase/firestore';

// --- Firebase Initialization ---
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const app = Object.keys(firebaseConfig).length > 0 ? initializeApp(firebaseConfig) : null;
const auth = app ? getAuth(app) : null;
const db = app ? getFirestore(app) : null;
const appId = typeof __app_id !== 'undefined' ? __app_id : 'resume-scorer-app';

// --- Default Criteria (matching the screenshot) ---
const DEFAULT_CRITERIA = [
 { id: 'c1', name: 'Docker and Containerization Expertise', weight: 9 },
 { id: 'c2', name: 'TypeScript and Node.js Proficiency', weight: 8 },
 { id: 'c3', name: 'Proven Ownership and Impact', weight: 7 },
 { id: 'c4', name: 'Test-Driven Development Excellence', weight: 7 },
 { id: 'c5', name: 'Microservices Architecture Design', weight: 7 },
 { id: 'c6', name: 'AWS Cloud Infrastructure', weight: 7 },
 { id: 'c7', name: 'Applied AI Experience', weight: 7 },
 { id: 'c8', name: 'Personality Score', weight: 5 },
];

export default function App() {
 const [user, setUser] = useState(null);
 const [candidates, setCandidates] = useState([]);
 const [criteria, setCriteria] = useState(DEFAULT_CRITERIA);
 
 // UI State
 const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard', 'add', 'settings'
 const [isAnalyzing, setIsAnalyzing] = useState(false);
 const [errorText, setErrorText] = useState('');
 
 // Form State
 const [candidateName, setCandidateName] = useState('');
 const [resumeText, setResumeText] = useState('');

 // JD Import State
 const [isGeneratingCriteria, setIsGeneratingCriteria] = useState(false);
 const [showJdInput, setShowJdInput] = useState(false);
 const [jdText, setJdText] = useState('');
 const [jdErrorText, setJdErrorText] = useState('');

 // API Key State
 const [groqApiKey, setGroqApiKey] = useState(localStorage.getItem('groqApiKey') || '');

 // --- Firebase Auth & Data Fetching ---
 useEffect(() => {
 if (!auth) return;
 const initAuth = async () => {
 try {
 if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
 await signInWithCustomToken(auth, __initial_auth_token);
 } else {
 await signInAnonymously(auth);
 }
 } catch (err) {
 console.error("Auth error:", err);
 }
 };
 initAuth();
 const unsubscribe = onAuthStateChanged(auth, setUser);
 return () => unsubscribe();
 }, []);

 useEffect(() => {
 if (!user || !db) return;
 const candidatesRef = collection(db, 'artifacts', appId, 'users', user.uid, 'candidates');
 const unsubscribe = onSnapshot(candidatesRef, 
 (snapshot) => {
 const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
 // Sort descending by date
 fetched.sort((a, b) => b.dateScreened - a.dateScreened);
 setCandidates(fetched);
 },
 (error) => {
 console.error("Firestore read error:", error);
 }
 );
 return () => unsubscribe();
 }, [user]);

 // --- API Call to Groq ---
 const analyzeResumeWithAI = async (name, text, currentCriteria) => {
 const apiKey = groqApiKey?.trim();
 if (!apiKey) throw new Error("Missing Groq API Key. Please add it in the Settings tab.");
 if (!apiKey.startsWith('gsk_')) throw new Error("Invalid Groq API Key. It should start with 'gsk_'.");
 
 const url = `https://api.groq.com/openai/v1/chat/completions`;

 // Dynamically build the expected scores JSON structure so the AI uses exact keys
 const criteriaNames = [];
 currentCriteria.forEach(c => { 
 criteriaNames.push(`"${c.name}"`);
 });

 const systemInstruction = `
 You are an expert technical recruiter and resume parser. Your ONLY job is to score the resume against the user's criteria.
 
 For EACH criterion, evaluate the candidate and assign a score from 0 to 100:
 - Deep impact/extensive experience = 80-100
 - Mentioned/basic experience = 40-70
 - No evidence = 0
 
 You MUST return your response as a valid JSON object matching this exact schema:
 {
 "scores": {
 // You MUST include ALL of the following keys exactly as written, even if the score is 0:
 ${criteriaNames.map(name => `${name}: <number>`).join(',\n ')}
 },
 "summary": "A 1-2 sentence summary of the candidate's fit."
 }
 `;

 const userPrompt = `
 Candidate Name: ${name}
 Criteria to Evaluate:
 ${JSON.stringify(currentCriteria.map(c => c.name))}

 Resume Text:
 ${text}
 `;

 const payload = {
 model: "llama-3.3-70b-versatile",
 messages: [
 { role: "system", content: systemInstruction },
 { role: "user", content: userPrompt }
 ],
 response_format: { type: "json_object" },
 temperature: 0.1
 };

 let attempt = 0;
 while (attempt < 3) {
 try {
 const response = await fetch(url, {
 method: 'POST',
 headers: { 
 'Content-Type': 'application/json',
 'Authorization': `Bearer ${apiKey}`
 },
 body: JSON.stringify(payload)
 });

 if (!response.ok) {
 const errText = await response.text();
 let errorMessage = `API Error ${response.status}`;
 try {
 const errJson = JSON.parse(errText);
 errorMessage += `: ${errJson.error?.message || errText}`;
 } catch(e) {
 errorMessage += `: ${errText}`;
 }
 throw new Error(errorMessage);
 }
 
 const data = await response.json();
 const jsonText = data.choices?.[0]?.message?.content;
 
 if (!jsonText) throw new Error("Empty response from AI");
 
 const aiResult = JSON.parse(jsonText);

 // Ensure all criteria exist in the returned object, defaulting to 0 if the AI missed any
 if (!aiResult.scores) aiResult.scores = {};
 currentCriteria.forEach(c => {
 if (typeof aiResult.scores[c.name] !== 'number') {
 aiResult.scores[c.name] = 0;
 }
 });

 // Mathematically calculate the weighted overall score locally for perfect accuracy
 let totalWeight = 0;
 let weightedSum = 0;
 currentCriteria.forEach(c => {
 totalWeight += c.weight;
 weightedSum += (aiResult.scores[c.name] * c.weight);
 });
 aiResult.overallScore = totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 0;

 return aiResult;
 } catch (err) {
 attempt++;
 if (attempt >= 3) throw err;
 await new Promise(r => setTimeout(r, Math.pow(2, attempt) * 1000));
 }
 }
 };

 // --- API Call to Groq for JD ---
 const generateCriteriaFromJD = async (jd) => {
 const apiKey = groqApiKey?.trim();
 if (!apiKey) throw new Error("Missing Groq API Key. Please add it in the Settings tab.");
 if (!apiKey.startsWith('gsk_')) throw new Error("Invalid Groq API Key. It should start with 'gsk_'.");
 
 const url = `https://api.groq.com/openai/v1/chat/completions`;

 const systemInstruction = `
 You are an expert technical recruiter. Analyze the provided Job Description (JD).
 Extract the top 5 to 8 most critical skills, technologies, or traits required for this role.
 Assign a weight from 1 to 10 for each criterion based on its importance in the JD.
 
 You MUST return your response as a valid JSON object matching this exact schema:
 {
 "criteria": [
 { "name": "Skill or Technology Name", "weight": 8 }
 ]
 }
 `;

 const payload = {
 model: "llama-3.3-70b-versatile",
 messages: [
 { role: "system", content: systemInstruction },
 { role: "user", content: jd }
 ],
 response_format: { type: "json_object" },
 temperature: 0.1
 };

 let attempt = 0;
 while (attempt < 3) {
 try {
 const response = await fetch(url, {
 method: 'POST',
 headers: { 
 'Content-Type': 'application/json',
 'Authorization': `Bearer ${apiKey}`
 },
 body: JSON.stringify(payload)
 });
 
 if (!response.ok) {
 const errText = await response.text();
 let errorMessage = `API Error ${response.status}`;
 try {
 const errJson = JSON.parse(errText);
 errorMessage += `: ${errJson.error?.message || errText}`;
 } catch(e) {
 errorMessage += `: ${errText}`;
 }
 throw new Error(errorMessage);
 }

 const data = await response.json();
 const jsonText = data.choices?.[0]?.message?.content;
 if (!jsonText) throw new Error("Empty response from AI");
 
 const parsed = JSON.parse(jsonText);
 // Extract the array from the object wrapper Groq requires
 return parsed.criteria || []; 
 } catch (err) {
 attempt++;
 if (attempt >= 3) throw err;
 await new Promise(r => setTimeout(r, Math.pow(2, attempt) * 1000));
 }
 }
 };

 const handleGenerateCriteria = async () => {
 if (!jdText.trim()) return;
 setIsGeneratingCriteria(true);
 setJdErrorText('');
 try {
 const aiCriteria = await generateCriteriaFromJD(jdText);
 const newCriteria = aiCriteria.map((c, idx) => ({
 id: `jd_${Date.now()}_${idx}`,
 name: c.name,
 weight: c.weight || 5
 }));
 setCriteria(newCriteria);
 setJdText('');
 setShowJdInput(false);
 } catch (err) {
 console.error("Failed to generate criteria:", err);
 setJdErrorText("Failed to extract criteria. Please try again.");
 } finally {
 setIsGeneratingCriteria(false);
 }
 };

 const handleAnalyze = async (e) => {
 e.preventDefault();
 if (!candidateName.trim()) {
 setErrorText("Please provide a candidate name.");
 return;
 }
 if (!resumeText.trim()) {
 setErrorText("Please provide resume text.");
 return;
 }

 setIsAnalyzing(true);
 setErrorText('');

 try {
 const aiResult = await analyzeResumeWithAI(candidateName, resumeText, criteria);
 
 const newCandidate = {
 name: candidateName,
 dateScreened: Date.now(),
 overallScore: aiResult.overallScore,
 scores: aiResult.scores,
 summary: aiResult.summary,
 };

 if (user && db) {
 const candidateId = crypto.randomUUID();
 const docRef = doc(db, 'artifacts', appId, 'users', user.uid, 'candidates', candidateId);
 await setDoc(docRef, newCandidate);
 } else {
 // Fallback to local memory if Firebase isn't ready
 setCandidates([{ id: crypto.randomUUID(), ...newCandidate }, ...candidates]);
 }

 setCandidateName('');
 setResumeText('');
 setActiveTab('dashboard');
 } catch (err) {
 setErrorText("Failed to analyze resume. Please try again. " + err.message);
 console.error(err);
 } finally {
 setIsAnalyzing(false);
 }
 };

 const handleDelete = async (id) => {
 if (user && db) {
 const docRef = doc(db, 'artifacts', appId, 'users', user.uid, 'candidates', id);
 await deleteDoc(docRef);
 } else {
 setCandidates(candidates.filter(c => c.id !== id));
 }
 };

 // --- UI Helpers ---
 const getScoreColor = (score) => {
 if (score >= 80) return 'bg-green-500 text-white';
 if (score >= 60) return 'bg-yellow-500 text-white';
 return 'bg-red-500 text-white';
 };

 const formatDate = (ts) => {
 const d = new Date(ts);
 return `${d.getMonth()+1}/${d.getDate()}/${d.getFullYear()}`;
 };

 return (
 <div className="min-h-screen bg-slate-50 font-sans text-slate-900 flex flex-col">
 {/* Top Header */}
 <header className="bg-[#004d61] text-white p-4 shadow-md flex justify-between items-center z-10">
 <div className="flex items-center space-x-3">
 <Database className="w-6 h-6 text-yellow-400" />
 <h1 className="text-xl font-bold tracking-wide">RecruitAI Parser</h1>
 </div>
 <nav className="flex space-x-2">
 <button 
 onClick={() => setActiveTab('dashboard')}
 className={`px-4 py-2 rounded-md transition flex items-center space-x-2 ${activeTab === 'dashboard' ? 'bg-white/20 font-semibold' : 'hover:bg-white/10'}`}
 >
 <Users className="w-4 h-4" /> <span>Dashboard</span>
 </button>
 <button 
 onClick={() => setActiveTab('add')}
 className={`px-4 py-2 rounded-md transition flex items-center space-x-2 ${activeTab === 'add' ? 'bg-white/20 font-semibold' : 'hover:bg-white/10'}`}
 >
 <UserPlus className="w-4 h-4" /> <span>Parse Resume</span>
 </button>
 <button 
 onClick={() => setActiveTab('settings')}
 className={`px-4 py-2 rounded-md transition flex items-center space-x-2 ${activeTab === 'settings' ? 'bg-white/20 font-semibold' : 'hover:bg-white/10'}`}
 >
 <Settings className="w-4 h-4" /> <span>Criteria</span>
 </button>
 </nav>
 </header>

 {/* Main Content Area */}
 <main className="flex-1 p-6 overflow-hidden flex flex-col">
 
 {/* DASHBOARD TAB */}
 {activeTab === 'dashboard' && (
 <div className="flex flex-col h-full max-w-7xl mx-auto w-full">
 {/* Warning/Info Banner similar to screenshot */}
 <div className="bg-[#f5a623] text-[#4a3106] p-4 rounded-t-lg shadow-sm flex justify-between items-center mb-0">
 <div>
 <h2 className="text-xl font-bold">Full Stack Engineer (AI Product) - Screened Candidates</h2>
 <p className="text-sm opacity-90">View and manage candidates analyzed by AI</p>
 </div>
 </div>

 {/* Table Container */}
 <div className="bg-white border border-slate-200 rounded-b-lg shadow-sm overflow-auto flex-1 relative">
 <table className="w-full text-sm text-left border-collapse min-w-[1200px]">
 <thead className="bg-slate-50 sticky top-0 shadow-sm z-10 text-slate-600 text-center text-xs">
 <tr>
 <th className="py-4 px-4 font-semibold border-b border-r w-48 text-left bg-slate-50 sticky left-0 z-20">Candidate Name</th>
 <th className="py-4 px-2 font-semibold border-b border-r w-24">Date Screened</th>
 <th className="py-4 px-2 font-semibold border-b border-r w-24">
 <div className="flex flex-col items-center">
 <BarChart3 className="w-4 h-4 mb-1 text-slate-400" />
 Overall Weighted Match
 </div>
 </th>
 {criteria.map(c => (
 <th key={c.id} className="py-4 px-2 font-semibold border-b border-r w-32 align-top">
 <div className="flex flex-col items-center justify-between h-full">
 <span className="mb-2">{c.name}</span>
 <span className="text-[10px] bg-slate-200 px-2 py-0.5 rounded-full">Weight: {c.weight}</span>
 </div>
 </th>
 ))}
 <th className="py-4 px-2 font-semibold border-b w-16">Actions</th>
 </tr>
 </thead>
 <tbody>
 {candidates.length === 0 ? (
 <tr>
 <td colSpan={criteria.length + 4} className="text-center py-12 text-slate-500">
 No candidates screened yet. Go to "Parse Resume" to add one.
 </td>
 </tr>
 ) : (
 candidates.map((candidate, idx) => (
 <tr key={candidate.id} className={`hover:bg-slate-50 transition-colors ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}>
 <td className="py-3 px-4 border-b border-r font-medium text-[#c47100] sticky left-0 bg-inherit z-10 flex items-center space-x-1">
 <span>{candidate.name}</span>
 <ChevronRight className="w-3 h-3 text-slate-400" />
 </td>
 <td className="py-3 px-2 border-b border-r text-center text-slate-500">
 {formatDate(candidate.dateScreened)}
 </td>
 <td className="py-3 px-2 border-b border-r text-center">
 <span className={`inline-flex items-center justify-center w-10 h-6 rounded text-xs font-bold ${getScoreColor(candidate.overallScore)}`}>
 {candidate.overallScore}%
 </span>
 </td>
 {criteria.map(c => {
 // Try to match the exact name, or fallback to a default if AI hallucinated the key slightly
 const score = candidate.scores?.[c.name] || 0;
 return (
 <td key={c.id} className="py-3 px-2 border-b border-r text-center">
 <span className={`inline-flex items-center justify-center w-10 h-6 rounded text-xs font-bold ${getScoreColor(score)}`}>
 {score}%
 </span>
 </td>
 );
 })}
 <td className="py-3 px-2 border-b text-center">
 <button 
 onClick={() => handleDelete(candidate.id)}
 className="text-red-400 hover:text-red-600 transition p-1"
 title="Delete Candidate"
 >
 <Trash2 className="w-4 h-4 mx-auto" />
 </button>
 </td>
 </tr>
 ))
 )}
 </tbody>
 </table>
 </div>
 </div>
 )}

 {/* PARSE RESUME TAB */}
 {activeTab === 'add' && (
 <div className="max-w-3xl mx-auto w-full bg-white p-8 rounded-xl shadow-sm border border-slate-200">
 <div className="flex items-center space-x-3 mb-6">
 <FileText className="w-6 h-6 text-blue-600" />
 <h2 className="text-2xl font-bold text-slate-800">Analyze New Candidate</h2>
 </div>
 
 <form onSubmit={handleAnalyze} className="space-y-6">
 <div>
 <label className="block text-sm font-semibold text-slate-700 mb-1">Candidate Name</label>
 <input 
 type="text" 
 value={candidateName}
 onChange={(e) => setCandidateName(e.target.value)}
 placeholder="e.g. Jane Doe"
 className="w-full px-4 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition"
 disabled={isAnalyzing}
 />
 </div>

 <div>
 <label className="block text-sm font-semibold text-slate-700 mb-1">Paste Resume Text</label>
 <p className="text-xs text-slate-500 mb-2">The AI will read this text and extract metrics based on your defined criteria.</p>
 <textarea 
 value={resumeText}
 onChange={(e) => setResumeText(e.target.value)}
 placeholder="Paste the raw text of the resume here..."
 className="w-full px-4 py-3 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition h-64 font-mono text-sm resize-y"
 disabled={isAnalyzing}
 />
 </div>

 {errorText && (
 <div className="bg-red-50 text-red-700 p-3 rounded-lg flex items-center space-x-2 text-sm">
 <AlertCircle className="w-4 h-4" />
 <span>{errorText}</span>
 </div>
 )}

 <div className="flex justify-end pt-4">
 <button 
 type="submit" 
 disabled={isAnalyzing || !candidateName || !resumeText}
 className="bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 px-6 rounded-lg transition shadow-sm flex items-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed"
 >
 {isAnalyzing ? (
 <>
 <Loader2 className="w-5 h-5 animate-spin" />
 <span>Analyzing Resume...</span>
 </>
 ) : (
 <>
 <CheckCircle2 className="w-5 h-5" />
 <span>Run AI Analysis</span>
 </>
 )}
 </button>
 </div>
 </form>
 </div>
 )}

 {/* SETTINGS TAB */}
 {activeTab === 'settings' && (
 <div className="max-w-3xl mx-auto w-full bg-white p-8 rounded-xl shadow-sm border border-slate-200">
 <div className="flex items-center space-x-3 mb-6">
 <Settings className="w-6 h-6 text-slate-600" />
 <h2 className="text-2xl font-bold text-slate-800">Settings & Criteria</h2>
 </div>

 {/* API Key Input Section */}
 <div className="mb-8 p-5 bg-slate-50 border border-slate-200 rounded-lg">
 <h3 className="text-sm font-bold text-slate-800 mb-1">Groq API Key</h3>
 <p className="text-xs text-slate-500 mb-3">Required to run the AI. Get a free key from <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="text-blue-500 hover:underline">console.groq.com</a>.</p>
 <input 
 type="password" 
 value={groqApiKey}
 onChange={(e) => {
 setGroqApiKey(e.target.value);
 localStorage.setItem('groqApiKey', e.target.value);
 }}
 placeholder="gsk_..."
 className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none font-mono text-sm"
 />
 </div>

 <p className="text-slate-600 mb-6 text-sm">
 Define the skills, technologies, and traits the AI should look for. Give each a weight (1-10) to influence the overall match score.
 </p>

 {/* JD Import Section */}
 <div className="mb-8 p-5 bg-indigo-50 border border-indigo-100 rounded-xl">
 <div className="flex justify-between items-center cursor-pointer" onClick={() => setShowJdInput(!showJdInput)}>
 <div className="flex items-center space-x-2">
 <Sparkles className="w-5 h-5 text-indigo-600" />
 <h3 className="font-bold text-indigo-900">Auto-Generate from Job Description</h3>
 </div>
 <ChevronRight className={`w-5 h-5 text-indigo-400 transition-transform ${showJdInput ? 'rotate-90' : ''}`} />
 </div>
 
 {showJdInput && (
 <div className="mt-4 space-y-3">
 <p className="text-xs text-indigo-700">Paste your job description below, and AI will automatically extract the key skills and assign appropriate weights.</p>
 <textarea 
 value={jdText}
 onChange={(e) => setJdText(e.target.value)}
 placeholder="Paste job description here..."
 className="w-full px-4 py-3 rounded-lg border border-indigo-200 focus:ring-2 focus:ring-indigo-500 outline-none transition h-32 font-mono text-sm resize-y bg-white"
 disabled={isGeneratingCriteria}
 />
 {jdErrorText && (
 <div className="text-red-600 text-xs flex items-center space-x-1">
 <AlertCircle className="w-3 h-3" />
 <span>{jdErrorText}</span>
 </div>
 )}
 <div className="flex justify-end">
 <button 
 onClick={handleGenerateCriteria}
 disabled={isGeneratingCriteria || !jdText.trim()}
 className="bg-indigo-600 hover:bg-indigo-700 text-white font-medium py-2 px-4 rounded-lg transition shadow-sm flex items-center space-x-2 disabled:opacity-50"
 >
 {isGeneratingCriteria ? (
 <><Loader2 className="w-4 h-4 animate-spin" /><span>Extracting...</span></>
 ) : (
 <><Briefcase className="w-4 h-4" /><span>Generate Criteria</span></>
 )}
 </button>
 </div>
 </div>
 )}
 </div>

 <div className="space-y-4">
 {criteria.map((c, idx) => (
 <div key={c.id} className="flex items-center space-x-4 bg-slate-50 p-3 rounded-lg border border-slate-200">
 <div className="font-mono text-slate-400 text-xs w-6 text-right">{idx + 1}.</div>
 <div className="flex-1">
 <input 
 type="text" 
 value={c.name}
 onChange={(e) => {
 const newCriteria = [...criteria];
 newCriteria[idx].name = e.target.value;
 setCriteria(newCriteria);
 }}
 className="w-full bg-transparent border-b border-transparent focus:border-blue-500 outline-none font-medium text-slate-800"
 />
 </div>
 <div className="flex items-center space-x-2 w-32">
 <label className="text-xs text-slate-500 uppercase tracking-wider">Weight</label>
 <input 
 type="number" 
 min="1" max="10"
 value={c.weight}
 onChange={(e) => {
 const newCriteria = [...criteria];
 newCriteria[idx].weight = parseInt(e.target.value) || 0;
 setCriteria(newCriteria);
 }}
 className="w-16 px-2 py-1 border border-slate-300 rounded text-center outline-none focus:ring-1 focus:ring-blue-500"
 />
 </div>
 <button 
 onClick={() => {
 if (criteria.length <= 1) return;
 setCriteria(criteria.filter(item => item.id !== c.id));
 }}
 className="text-slate-400 hover:text-red-500 transition"
 >
 <Trash2 className="w-4 h-4" />
 </button>
 </div>
 ))}
 </div>

 <button 
 onClick={() => {
 setCriteria([...criteria, { id: `new_${Date.now()}`, name: 'New Skill', weight: 5 }]);
 }}
 className="mt-6 text-blue-600 hover:text-blue-800 text-sm font-semibold flex items-center space-x-1"
 >
 <UserPlus className="w-4 h-4" />
 <span>Add Criterion</span>
 </button>
 </div>
 )}

 </main>
 </div>
 );
}
