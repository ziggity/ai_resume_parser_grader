# ai_resume_parser_grader
RecruitAI: Codebase and Database Architecture Overview
RecruitAI is a Single Page Application (SPA) built with React that operates entirely in the browser. Because it doesn't rely on a traditional custom backend (like Node.js or Python), it utilizes "Backend-as-a-Service" (BaaS) solutions and direct API integrations to handle data storage, authentication, and AI processing securely.
1. Database Architecture: Firebase Firestore
The application uses Firebase Firestore, a NoSQL, document-oriented database. Instead of tables and rows like a traditional SQL database, Firestore uses Collections and Documents.
How Auth Works
Before interacting with the database, the app automatically authenticates the user using Firebase Auth. It checks the Canvas environment for an injected __initial_auth_token and uses signInWithCustomToken. If that isn't available, it falls back to a secure signInAnonymously guest session. This ensures that every user has a unique uid (User ID).
The Data Schema (Path)
To keep candidate data secure and private to the individual user, the database reads and writes to a highly specific, nested path:
artifacts / {appId} / users / {user.uid} / candidates / {candidateId}
artifacts & {appId}: The root structure isolating this specific application's data.
users / {user.uid}: Creates a private sandbox for the currently logged-in user.
candidates (Collection): The bucket holding all parsed resumes for this user.
{candidateId} (Document): A specific JSON-like object representing one candidate.
Real-Time Synchronization
The app uses Firebase's onSnapshot listener. Instead of manually "fetching" data every time a change is made, onSnapshot opens a live websocket connection to the candidates collection. Whenever a new candidate is saved (or an existing one is deleted/updated with IPQS data), Firestore instantly pushes the new data array to the React app, automatically updating the dashboard UI.
2. Codebase Structure: React SPA
The entire application is housed within a single App.jsx file, structured into several logical blocks.
Core Dependencies
React (useState, useEffect): Manages local memory (like active tabs, text inputs, and API keys) and lifecycle events (like initializing Firebase on load).
Lucide React: Provides the SVG icons used throughout the UI.
Firebase SDK: Provides the driver to interact with Auth and Firestore.
State Management
The selected code highlights the initialization of the application's core state:
user: Holds the authenticated Firebase user session.
candidates: The local array syncing with Firestore.
criteria: The customizable array of skills and weights the AI uses to score candidates.
parseQueue: An array managing the batch processing of multiple resumes sequentially.
API Integrations
Since there is no custom backend, the React frontend handles business logic by calling external APIs directly:
Groq API (AI Engine): The analyzeCriteriaWithAI and analyzeAnomalyWithAI functions construct heavily engineered prompts enforcing strict JSON outputs (response_format: { type: "json_object" }). They run in parallel using Promise.all to save time.
IPQualityScore (IPQS): The handleVerifyPhone function sanitizes phone numbers extracted by Groq and sends them to IPQS to check for VOIP/Fraud risk. Because this is called from a browser, the app wraps the request in a CORS proxy (api.allorigins.win) to bypass standard web security blocks.
Fallback Mechanisms
The codebase is designed to be highly resilient. If Firebase fails to initialize or the network drops, functions like handleAnalyze have a fallback built-in:
if (user && db) {
  // Save to cloud database
  await setDoc(docRef, newCandidate);
} else {
  // Fallback to local memory so the app doesn't crash
  setCandidates(prev => [{ id: crypto.randomUUID(), ...newCandidate }, ...prev]);
}

This ensures the user can continue testing the application in the Canvas even if cloud storage is temporarily unavailable.


This code is the foundation for a tool called **RecruitAI | Unified Parser**. It’s a sophisticated recruitment dashboard designed to automate the initial screening of candidates using Large Language Models (LLMs) and fraud detection APIs.

Think of it as an "AI Gatekeeper" for hiring managers. Here is a breakdown of what it actually does:

### 1. The Core Workflow: "Paste to Score"
The primary function is to take raw resume text and turn it into structured data.
* **Bulk Analysis:** You can add multiple candidates to a `parseQueue`.
* **AI Scoring:** It sends resume text to the **Groq API** (using the Llama 3.3 70B model). The AI acts as a technical recruiter, scoring the candidate (0–100) against specific criteria like "Docker," "AWS," or "TypeScript."
* **Automatic Summaries:** It generates a 1–2 sentence "fit summary" so you don't have to read the whole resume immediately.

### 2. The "Anomaly" & Fraud Detection
This is more than just a resume scanner; it has a built-in "trust" layer:
* **Red Flag Detection:** The AI specifically looks for "suspiciously perfect wording," conflicting dates, or missing info.
* **Phone Verification:** It integrates with **IPQualityScore (IPQS)**. It can check if a phone number is valid and, more importantly, if it’s a **VOIP number** (often used by scammers or bots).
* **Consistency Checks:** It assigns a "Consistency Level" (High, Medium, or Low) based on the resume's internal logic.

### 3. Smart Criteria Management
Instead of manually typing out what you're looking for, the code includes a feature to **generate criteria from a Job Description (JD)**. 
* You paste a JD, and the AI extracts the top 5–8 skills and assigns them "weights" (importance levels) automatically.

### 4. Data & Infrastructure
The app handles data storage and security on the fly:
* **Real-time Database:** It uses **Firebase Firestore** to save candidate reports. When a candidate is analyzed, the data is pushed to the cloud and immediately appears on the dashboard for all users.
* **State Persistence:** It saves your API keys (`Groq` and `IPQS`) in your browser’s `localStorage`, so you don't have to re-enter them every time you open the app.

---

### Tech Stack Overview

| Component | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React (Hooks) | UI Logic and State management. |
| **Styling** | Tailwind CSS | Layout and "Slate" themed design. |
| **Icons** | Lucide-React | Visual indicators (Shields, Users, Graphs). |
| **Backend** | Firebase | Auth (Anonymous/Token) and Firestore (NoSQL database). |
| **AI Engine** | Groq (Llama 3.3) | High-speed resume parsing and skill scoring. |
| **Verification** | IPQualityScore | Phone fraud and VOIP detection. |

### Summary of UI Tabs
* **Dashboard:** A birds-eye view table of all screened candidates, their match scores, and "Anomaly" ratings.
* **Parse Resume:** The "Input" area where you paste raw text and trigger the AI analysis.
* **Settings:** Where you manage your API keys and fine-tune the skills/weights the AI uses for scoring.

