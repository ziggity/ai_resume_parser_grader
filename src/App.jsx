import React, { useState, useEffect } from 'react';
import {
 Users, UserPlus, Settings, ChevronRight,
 Trash2, Loader2, FileText, CheckCircle2,
 AlertCircle, BarChart3, Database,
 Sparkles, Briefcase, ShieldCheck,
 AlertTriangle, User, Linkedin, Mail, Phone, Key, X
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithCustomToken, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot } from 'firebase/firestore';


// --- Firebase Initialization ---
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const app = Object.keys(firebaseConfig).length > 0 ? initializeApp(firebaseConfig) : null;
const auth = app ? getAuth(app) : null;
const db = app ? getFirestore(app) : null;
const appId = typeof __app_id !== 'undefined' ? __app_id : 'recruit-ai-unified';


// --- Default Criteria ---
const DEFAULT_CRITERIA = [
 { id: 'c1', name: 'Docker and Containerization', weight: 9 },
 { id: 'c2', name: 'TypeScript and Node.js', weight: 8 },
 { id: 'c3', name: 'AWS Cloud Infrastructure', weight: 7 },
 { id: 'c4', name: 'Applied AI Experience', weight: 7 },
];


export default function App() {
 const [user, setUser] = useState(null);
 const [candidates, setCandidates] = useState([]);
 const [criteria, setCriteria] = useState(DEFAULT_CRITERIA);
  // UI State
 const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard', 'add', 'settings'
 const [viewCandidate, setViewCandidate] = useState(null); // For the details modal
 const [isAnalyzing, setIsAnalyzing] = useState(false);
 const [loadingStep, setLoadingStep] = useState('');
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
       fetched.sort((a, b) => b.dateScreened - a.dateScreened);
       setCandidates(fetched);
     },
     (error) => console.error("Firestore read error:", error)
   );
   return () => unsubscribe();
 }, [user]);


 // --- API Call 1: Score Resume against Criteria ---
 const analyzeCriteriaWithAI = async (name, text, currentCriteria) => {
   const url = `https://api.groq.com/openai/v1/chat/completions`;
   const criteriaNames = currentCriteria.map(c => `"${c.name}"`);


   const systemInstruction = `
     You are an expert technical recruiter. Score the resume against the user's criteria (0 to 100).
     - Deep impact/extensive experience = 80-100
     - Mentioned/basic experience = 40-70
     - No evidence = 0
     Return a valid JSON object:
     {
       "scores": { ${criteriaNames.map(name => `${name}: <number>`).join(', ')} },
       "summary": "A 1-2 sentence summary of the candidate's fit."
     }
   `;


   const payload = {
     model: "llama-3.3-70b-versatile",
     messages: [
       { role: "system", content: systemInstruction },
       { role: "user", content: `Name: ${name}\nResume:\n${text.substring(0, 8000)}` }
     ],
     response_format: { type: "json_object" },
     temperature: 0.1
   };


   let attempt = 0;
   while (attempt < 3) {
     try {
       const response = await fetch(url, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${groqApiKey.trim()}` },
         body: JSON.stringify(payload)
       });
       if (!response.ok) throw new Error(`API Error ${response.status}`);
       const data = await response.json();
       const aiResult = JSON.parse(data.choices[0].message.content);


       if (!aiResult.scores) aiResult.scores = {};
       let totalWeight = 0, weightedSum = 0;
       currentCriteria.forEach(c => {
         if (typeof aiResult.scores[c.name] !== 'number') aiResult.scores[c.name] = 0;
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


 // --- API Call 2: Detect Anomalies & Fraud ---
 const analyzeAnomalyWithAI = async (text) => {
   const url = `https://api.groq.com/openai/v1/chat/completions`;
   const prompt = `
     Analyze this resume text. Look for red flags, conflicting dates, missing contact info, or suspiciously perfect wording.
     Return ONLY a JSON object matching this structure:
     {
       "consistencyLevel": "HIGH CONSISTENCY" | "MEDIUM CONSISTENCY" | "LOW CONSISTENCY",
       "anomalyScore": (number 0-100, 0=perfect, 100=highly suspicious),
       "scoreDrivers": [ { "score": "+6 or -10", "reason": "Short reason" } ],
       "signalVerification": {
         "identity": "Verified / Not Found / Suspicious",
         "linkedin": "Verified URL / Missing",
         "email": "Standard / Sketchy domain",
         "phone": "Present / Missing"
       }
     }
     Resume Text: ${text.substring(0, 8000)}
   `;


   const payload = {
     model: "llama-3.3-70b-versatile",
     messages: [
       { role: "system", content: "You are an expert HR security AI. Reply only in JSON." },
       { role: "user", content: prompt }
     ],
     response_format: { type: "json_object" },
     temperature: 0.1
   };


   let attempt = 0;
   while (attempt < 3) {
     try {
       const response = await fetch(url, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${groqApiKey.trim()}` },
         body: JSON.stringify(payload)
       });
       if (!response.ok) throw new Error(`API Error ${response.status}`);
       const data = await response.json();
       return JSON.parse(data.choices[0].message.content);
     } catch (err) {
       attempt++;
       if (attempt >= 3) throw err;
       await new Promise(r => setTimeout(r, Math.pow(2, attempt) * 1000));
     }
   }
 };


 // --- API Call 3: Generate Criteria from JD ---
 const generateCriteriaFromJD = async (jd) => {
   const url = `https://api.groq.com/openai/v1/chat/completions`;
   const payload = {
     model: "llama-3.3-70b-versatile",
     messages: [
       { role: "system", content: "Extract top 5-8 skills from JD. Assign weights 1-10. Return JSON: {\"criteria\": [{\"name\": \"Skill\", \"weight\": 8}]}" },
       { role: "user", content: jd }
     ],
     response_format: { type: "json_object" },
     temperature: 0.1
   };


   const response = await fetch(url, {
     method: 'POST',
     headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${groqApiKey.trim()}` },
     body: JSON.stringify(payload)
   });
   const data = await response.json();
   return JSON.parse(data.choices[0].message.content).criteria || [];
 };


 // --- Handlers ---
 const handleGenerateCriteria = async () => {
   if (!jdText.trim() || !groqApiKey) return;
   setIsGeneratingCriteria(true);
   setJdErrorText('');
   try {
     const aiCriteria = await generateCriteriaFromJD(jdText);
     const newCriteria = aiCriteria.map((c, idx) => ({ id: `jd_${Date.now()}_${idx}`, name: c.name, weight: c.weight || 5 }));
     setCriteria(newCriteria);
     setJdText('');
     setShowJdInput(false);
   } catch (err) {
     setJdErrorText("Failed to extract criteria. Please try again.");
   } finally {
     setIsGeneratingCriteria(false);
   }
 };


 const handleAnalyze = async (e) => {
   e.preventDefault();
   if (!groqApiKey.trim() || !groqApiKey.startsWith('gsk_')) {
     setErrorText("Valid Groq API Key required. Check Settings."); return;
   }
   if (!candidateName.trim() || !resumeText.trim()) {
     setErrorText("Please provide candidate name and resume text."); return;
   }


   setIsAnalyzing(true);
   setErrorText('');
   setLoadingStep('Running AI Analysis (Criteria & Forensics)...');


   try {
     // Run both inferences in parallel to save time
     const [criteriaData, anomalyData] = await Promise.all([
       analyzeCriteriaWithAI(candidateName, resumeText, criteria),
       analyzeAnomalyWithAI(resumeText)
     ]);


     const newCandidate = {
       name: candidateName,
       dateScreened: Date.now(),
       overallScore: criteriaData.overallScore,
       scores: criteriaData.scores,
       summary: criteriaData.summary,
       anomaly: anomalyData
     };


     if (user && db) {
       const docRef = doc(db, 'artifacts', appId, 'users', user.uid, 'candidates', crypto.randomUUID());
       await setDoc(docRef, newCandidate);
     } else {
       setCandidates([{ id: crypto.randomUUID(), ...newCandidate }, ...candidates]);
     }


     setCandidateName('');
     setResumeText('');
     setActiveTab('dashboard');
   } catch (err) {
     setErrorText("Failed to analyze resume: " + err.message);
   } finally {
     setIsAnalyzing(false);
     setLoadingStep('');
   }
 };


 const handleDelete = async (e, id) => {
   e.stopPropagation(); // Prevent opening modal
   if (user && db) {
     await deleteDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'candidates', id));
   } else {
     setCandidates(candidates.filter(c => c.id !== id));
   }
 };


 // --- Helpers ---
 const getScoreColor = (score) => {
   if (score >= 80) return 'bg-green-500 text-white';
   if (score >= 60) return 'bg-amber-500 text-white';
   return 'bg-red-500 text-white';
 };
  const getAnomalyColor = (score) => {
   if (score < 30) return 'text-green-600';
   if (score < 60) return 'text-amber-500';
   return 'text-red-600';
 };


 return (
   <div className="min-h-screen bg-slate-50 font-sans text-slate-900 flex flex-col">
     {/* Top Header */}
     <header className="bg-slate-900 text-white p-4 shadow-md flex justify-between items-center z-10">
       <div className="flex items-center space-x-3">
         <Database className="w-6 h-6 text-blue-400" />
         <h1 className="text-xl font-bold tracking-wide flex items-center gap-2">
           RecruitAI <span className="text-slate-500 font-normal">| Unified Parser</span>
         </h1>
       </div>
       <nav className="flex space-x-2">
         <button onClick={() => setActiveTab('dashboard')} className={`px-4 py-2 rounded-md transition flex items-center space-x-2 ${activeTab === 'dashboard' ? 'bg-white/10 font-semibold' : 'hover:bg-white/5'}`}>
           <Users className="w-4 h-4" /> <span>Dashboard</span>
         </button>
         <button onClick={() => setActiveTab('add')} className={`px-4 py-2 rounded-md transition flex items-center space-x-2 ${activeTab === 'add' ? 'bg-white/10 font-semibold' : 'hover:bg-white/5'}`}>
           <UserPlus className="w-4 h-4" /> <span>Parse Resume</span>
         </button>
         <button onClick={() => setActiveTab('settings')} className={`px-4 py-2 rounded-md transition flex items-center space-x-2 ${activeTab === 'settings' ? 'bg-white/10 font-semibold' : 'hover:bg-white/5'}`}>
           <Settings className="w-4 h-4" /> <span>Settings</span>
         </button>
       </nav>
     </header>


     {/* Main Content Area */}
     <main className="flex-1 p-6 overflow-hidden flex flex-col relative">
      
       {/* DASHBOARD TAB */}
       {activeTab === 'dashboard' && (
         <div className="flex flex-col h-full max-w-7xl mx-auto w-full">
           <div className="bg-blue-600 text-white p-5 rounded-t-xl shadow-sm flex justify-between items-center">
             <div>
               <h2 className="text-xl font-bold">Candidate Pipeline</h2>
               <p className="text-sm text-blue-100">Click on any candidate row to view detailed Criteria & Anomaly Reports</p>
             </div>
           </div>


           <div className="bg-white border border-slate-200 rounded-b-xl shadow-sm overflow-auto flex-1 relative">
             <table className="w-full text-sm text-left border-collapse min-w-[1200px]">
               <thead className="bg-slate-50 sticky top-0 shadow-sm z-10 text-slate-600 text-center text-xs">
                 <tr>
                   <th className="py-4 px-4 font-semibold border-b border-r w-48 text-left sticky left-0 bg-slate-50 z-20">Candidate Name</th>
                   <th className="py-4 px-2 font-semibold border-b border-r w-24">Date Screened</th>
                   <th className="py-4 px-2 font-semibold border-b border-r w-24 bg-blue-50/50">
                     <div className="flex flex-col items-center">
                       <BarChart3 className="w-4 h-4 mb-1 text-blue-500" /> Overall Match
                     </div>
                   </th>
                   <th className="py-4 px-2 font-semibold border-b border-r w-24 bg-slate-100/50">
                     <div className="flex flex-col items-center">
                       <ShieldCheck className="w-4 h-4 mb-1 text-slate-500" /> Anomaly Score
                     </div>
                   </th>
                   {criteria.map(c => (
                     <th key={c.id} className="py-4 px-2 font-semibold border-b border-r w-32 align-top text-slate-500">
                       <div className="flex flex-col items-center justify-between h-full">
                         <span className="mb-2 leading-tight">{c.name}</span>
                         <span className="text-[10px] bg-slate-200 px-2 py-0.5 rounded-full">Wt: {c.weight}</span>
                       </div>
                     </th>
                   ))}
                   <th className="py-4 px-2 font-semibold border-b w-16">Actions</th>
                 </tr>
               </thead>
               <tbody>
                 {candidates.length === 0 ? (
                   <tr>
                     <td colSpan={criteria.length + 5} className="text-center py-12 text-slate-500">
                       No candidates screened yet. Go to "Parse Resume" to add one.
                     </td>
                   </tr>
                 ) : (
                   candidates.map((candidate, idx) => (
                     <tr
                       key={candidate.id}
                       onClick={() => setViewCandidate(candidate)}
                       className={`hover:bg-blue-50 cursor-pointer transition-colors ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}
                     >
                       <td className="py-3 px-4 border-b border-r font-medium text-blue-700 sticky left-0 bg-inherit z-10 flex items-center space-x-1">
                         <span>{candidate.name}</span>
                       </td>
                       <td className="py-3 px-2 border-b border-r text-center text-slate-500">
                         {new Date(candidate.dateScreened).toLocaleDateString()}
                       </td>
                       <td className="py-3 px-2 border-b border-r text-center bg-blue-50/30">
                         <span className={`inline-flex items-center justify-center w-10 h-6 rounded text-xs font-bold ${getScoreColor(candidate.overallScore)}`}>
                           {candidate.overallScore}%
                         </span>
                       </td>
                       <td className="py-3 px-2 border-b border-r text-center bg-slate-50/30">
                         <span className={`font-bold ${getAnomalyColor(candidate.anomaly?.anomalyScore || 0)}`}>
                           {candidate.anomaly?.anomalyScore || 0}
                         </span>
                       </td>
                       {criteria.map(c => {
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
                         <button onClick={(e) => handleDelete(e, candidate.id)} className="text-slate-400 hover:text-red-600 transition p-1" title="Delete">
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
          
           {!groqApiKey && (
             <div className="mb-6 p-4 bg-amber-50 text-amber-800 rounded-lg flex items-center gap-3 text-sm border border-amber-200">
               <AlertTriangle className="w-5 h-5 flex-shrink-0" />
               <p>You need to set your Groq API Key in the <button onClick={()=>setActiveTab('settings')} className="font-bold underline">Settings Tab</button> before parsing.</p>
             </div>
           )}


           <form onSubmit={handleAnalyze} className="space-y-6">
             <div>
               <label className="block text-sm font-semibold text-slate-700 mb-1">Candidate Name</label>
               <input
                 type="text"
                 value={candidateName}
                 onChange={(e) => setCandidateName(e.target.value)}
                 placeholder="e.g. Jane Doe"
                 className="w-full px-4 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 outline-none transition"
                 disabled={isAnalyzing}
               />
             </div>


             <div>
               <label className="block text-sm font-semibold text-slate-700 mb-1">Paste Resume Text</label>
               <p className="text-xs text-slate-500 mb-2">The AI will extract criteria metrics AND run forensic anomaly checks.</p>
               <textarea
                 value={resumeText}
                 onChange={(e) => setResumeText(e.target.value)}
                 placeholder="Paste the raw text of the resume here..."
                 className="w-full px-4 py-3 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 outline-none transition h-64 font-mono text-sm resize-y"
                 disabled={isAnalyzing}
               />
             </div>


             {errorText && (
               <div className="bg-red-50 text-red-700 p-3 rounded-lg flex items-center space-x-2 text-sm border border-red-200">
                 <AlertCircle className="w-4 h-4 flex-shrink-0" />
                 <span>{errorText}</span>
               </div>
             )}


             <div className="flex justify-end pt-4 border-t border-slate-100">
               <button
                 type="submit"
                 disabled={isAnalyzing || !candidateName || !resumeText || !groqApiKey}
                 className="bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 px-6 rounded-lg transition shadow-sm flex items-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed"
               >
                 {isAnalyzing ? (
                   <><Loader2 className="w-5 h-5 animate-spin" /><span>{loadingStep || 'Analyzing...'}</span></>
                 ) : (
                   <><CheckCircle2 className="w-5 h-5" /><span>Run Dual Analysis</span></>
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


           <div className="mb-8 p-5 bg-slate-50 border border-slate-200 rounded-lg">
             <h3 className="text-sm font-bold text-slate-800 mb-1 flex items-center gap-2"><Key className="w-4 h-4 text-slate-500"/> Groq API Key</h3>
             <p className="text-xs text-slate-500 mb-3">Required to run Llama-3. Get a free key from <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="text-blue-500 hover:underline">console.groq.com</a>.</p>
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


           <div className="mb-8 p-5 bg-indigo-50 border border-indigo-100 rounded-xl">
             <div className="flex justify-between items-center cursor-pointer" onClick={() => setShowJdInput(!showJdInput)}>
               <div className="flex items-center space-x-2">
                 <Sparkles className="w-5 h-5 text-indigo-600" />
                 <h3 className="font-bold text-indigo-900">Auto-Generate Criteria from JD</h3>
               </div>
               <ChevronRight className={`w-5 h-5 text-indigo-400 transition-transform ${showJdInput ? 'rotate-90' : ''}`} />
             </div>
             {showJdInput && (
               <div className="mt-4 space-y-3">
                 <textarea
                   value={jdText}
                   onChange={(e) => setJdText(e.target.value)}
                   placeholder="Paste job description here..."
                   className="w-full px-4 py-3 rounded-lg border border-indigo-200 focus:ring-2 focus:ring-indigo-500 outline-none h-32 font-mono text-sm resize-y bg-white"
                   disabled={isGeneratingCriteria}
                 />
                 {jdErrorText && <div className="text-red-600 text-xs flex items-center space-x-1"><AlertCircle className="w-3 h-3" /><span>{jdErrorText}</span></div>}
                 <div className="flex justify-end">
                   <button
                     onClick={handleGenerateCriteria}
                     disabled={isGeneratingCriteria || !jdText.trim()}
                     className="bg-indigo-600 hover:bg-indigo-700 text-white font-medium py-2 px-4 rounded-lg transition shadow-sm flex items-center space-x-2 disabled:opacity-50"
                   >
                     {isGeneratingCriteria ? <><Loader2 className="w-4 h-4 animate-spin" /><span>Extracting...</span></> : <><Briefcase className="w-4 h-4" /><span>Generate Criteria</span></>}
                   </button>
                 </div>
               </div>
             )}
           </div>


           <div className="space-y-3">
             <p className="text-slate-600 mb-4 text-sm font-semibold">Current Evaluation Criteria (Weight 1-10)</p>
             {criteria.map((c, idx) => (
               <div key={c.id} className="flex items-center space-x-4 bg-slate-50 p-3 rounded-lg border border-slate-200">
                 <div className="font-mono text-slate-400 text-xs w-6 text-right">{idx + 1}.</div>
                 <div className="flex-1">
                   <input
                     type="text"
                     value={c.name}
                     onChange={(e) => {
                       const newC = [...criteria]; newC[idx].name = e.target.value; setCriteria(newC);
                     }}
                     className="w-full bg-transparent border-b border-transparent focus:border-blue-500 outline-none font-medium text-slate-800"
                   />
                 </div>
                 <input
                   type="number" min="1" max="10" value={c.weight}
                   onChange={(e) => {
                     const newC = [...criteria]; newC[idx].weight = parseInt(e.target.value) || 0; setCriteria(newC);
                   }}
                   className="w-16 px-2 py-1 border border-slate-300 rounded text-center outline-none focus:ring-1 focus:ring-blue-500 text-sm font-bold"
                 />
                 <button onClick={() => setCriteria(criteria.filter(item => item.id !== c.id))} className="text-slate-400 hover:text-red-500">
                   <Trash2 className="w-4 h-4" />
                 </button>
               </div>
             ))}
             <button onClick={() => setCriteria([...criteria, { id: `new_${Date.now()}`, name: 'New Skill', weight: 5 }])} className="mt-4 text-blue-600 hover:text-blue-800 text-sm font-semibold flex items-center space-x-1">
               <UserPlus className="w-4 h-4" /><span>Add Criterion</span>
             </button>
           </div>
         </div>
       )}


     </main>


     {/* CANDIDATE DETAILS MODAL */}
     {viewCandidate && (
       <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
         <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto flex flex-col">
          
           <div className="sticky top-0 bg-white border-b border-slate-100 p-5 flex justify-between items-center z-10">
             <div>
               <h2 className="text-2xl font-bold text-slate-800">{viewCandidate.name}</h2>
               <p className="text-sm text-slate-500">Analyzed on {new Date(viewCandidate.dateScreened).toLocaleDateString()}</p>
             </div>
             <button onClick={() => setViewCandidate(null)} className="p-2 hover:bg-slate-100 rounded-full transition">
               <X className="w-6 h-6 text-slate-500" />
             </button>
           </div>


           <div className="p-6 space-y-8">
             {/* Top Summary Cards */}
             <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              
               {/* Match Card */}
               <div className="bg-slate-50 rounded-xl p-5 border border-slate-200">
                 <div className="flex justify-between items-start mb-4">
                   <h3 className="font-bold flex items-center gap-2 text-slate-700"><BarChart3 className="w-5 h-5 text-blue-500"/> Technical Match</h3>
                   <span className={`text-2xl font-black ${getScoreColor(viewCandidate.overallScore).replace('bg-', 'text-').replace(' text-white', '')}`}>
                     {viewCandidate.overallScore}%
                   </span>
                 </div>
                 <p className="text-sm text-slate-600 leading-relaxed italic border-l-2 border-slate-300 pl-3">"{viewCandidate.summary}"</p>
               </div>


               {/* Anomaly Card */}
               <div className="bg-slate-50 rounded-xl p-5 border border-slate-200">
                 <div className="flex justify-between items-start mb-4">
                   <h3 className="font-bold flex items-center gap-2 text-slate-700"><ShieldCheck className="w-5 h-5 text-indigo-500"/> Anomaly Status</h3>
                   <div className="text-right">
                     <span className={`text-2xl font-black block ${getAnomalyColor(viewCandidate.anomaly?.anomalyScore || 0)}`}>
                       {viewCandidate.anomaly?.anomalyScore || 0}
                     </span>
                     <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Risk Score</span>
                   </div>
                 </div>
                 <p className={`text-sm font-bold uppercase tracking-wider ${getAnomalyColor(viewCandidate.anomaly?.anomalyScore || 0)}`}>
                   {viewCandidate.anomaly?.consistencyLevel || 'N/A'}
                 </p>
               </div>
             </div>


             {/* Detailed Breakdown */}
             <div className="grid md:grid-cols-2 gap-8 border-t border-slate-100 pt-8">
              
               {/* Left: Criteria */}
               <div>
                 <h4 className="font-bold text-slate-800 mb-4 flex items-center gap-2 pb-2 border-b"><Briefcase className="w-4 h-4 text-blue-500"/> Skill Evaluation Breakdown</h4>
                 <ul className="space-y-3">
                   {criteria.map(c => {
                     const score = viewCandidate.scores?.[c.name] || 0;
                     return (
                       <li key={c.id} className="flex justify-between items-center text-sm bg-white border border-slate-100 p-2.5 rounded-lg shadow-sm">
                         <span className="text-slate-700 font-medium">{c.name}</span>
                         <span className={`px-2.5 py-1 rounded text-xs font-bold ${getScoreColor(score)}`}>{score}%</span>
                       </li>
                     )
                   })}
                 </ul>
               </div>


               {/* Right: Anomaly Details */}
               {viewCandidate.anomaly && (
                 <div className="space-y-8">
                   <div>
                     <h4 className="font-bold text-slate-800 mb-4 flex items-center gap-2 pb-2 border-b"><AlertTriangle className="w-4 h-4 text-amber-500" /> Fraud/Anomaly Drivers</h4>
                     <ul className="space-y-2">
                       {viewCandidate.anomaly.scoreDrivers?.map((driver, idx) => {
                         const isPositive = String(driver.score).includes('-');
                         return (
                           <li key={idx} className="flex gap-3 text-sm items-start bg-white border border-slate-100 p-2.5 rounded-lg shadow-sm">
                             <span className={`font-bold px-2 py-0.5 rounded text-xs ${isPositive ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{driver.score}</span>
                             <span className="text-slate-600 pt-0.5 leading-tight">{driver.reason}</span>
                           </li>
                         );
                       })}
                     </ul>
                   </div>


                   <div>
                     <h4 className="font-bold text-slate-800 mb-4 flex items-center gap-2 pb-2 border-b"><User className="w-4 h-4 text-blue-500" /> Signal Verification</h4>
                     <div className="grid grid-cols-2 gap-3">
                        <SignalBox icon={<User className="w-4 h-4"/>} label="Identity" value={viewCandidate.anomaly.signalVerification?.identity} />
                        <SignalBox icon={<Linkedin className="w-4 h-4"/>} label="LinkedIn" value={viewCandidate.anomaly.signalVerification?.linkedin} />
                        <SignalBox icon={<Mail className="w-4 h-4"/>} label="Email" value={viewCandidate.anomaly.signalVerification?.email} />
                        <SignalBox icon={<Phone className="w-4 h-4"/>} label="Phone" value={viewCandidate.anomaly.signalVerification?.phone} />
                     </div>
                   </div>
                 </div>
               )}
             </div>
           </div>
         </div>
       </div>
     )}


   </div>
 );
}


// Helper component for modal signal grid
function SignalBox({ icon, label, value }) {
 const isVerified = (value||'').toLowerCase().includes('verified') || (value||'').toLowerCase().includes('found') || (value||'').toLowerCase().includes('standard');
 const isFlagged = (value||'').toLowerCase().includes('missing') || (value||'').toLowerCase().includes('suspicious') || (value||'').toLowerCase().includes('not found') || (value||'').toLowerCase().includes('sketchy');
 return (
   <div className="bg-white border border-slate-100 p-3 rounded-lg shadow-sm text-sm">
     <div className={`flex items-center gap-2 mb-1 ${isVerified ? 'text-green-500' : isFlagged ? 'text-amber-500' : 'text-slate-400'}`}>
       {icon} <span className="font-semibold text-slate-700">{label}</span>
     </div>
     <div className={`${isVerified ? 'text-slate-600' : isFlagged ? 'text-amber-700 font-medium' : 'text-slate-500'} text-xs leading-tight`}>
       {value || 'N/A'}
     </div>
   </div>
 );
}



