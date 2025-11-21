// Deno Edge Function: Karnataka Trip Planner - Unified Chat and Caching
import { serve } from "https://deno.land/std@0.177.1/http/server.ts";
import { createClient } from "supabase-js"; 

// --- Configuration ---
const GEMINI_MODEL = "gemini-2.5-flash"; 
const MAX_PROMPT_LENGTH = 3000; // chars
const MAX_WIKI_LENGTH = 500;    // chars
const MAX_OUTPUT_TOKENS = 7024; // tokens

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
};

// --- Supabase Client Initialization ---
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") as string;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") as string;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
        persistSession: false,
    },
    db: {
        schema: 'public',
    }
});
// ----------------------------------------


// --------- Wikipedia helper (Uses Cache) -----------
async function fetchWikipediaSummary(city: string) {
  // 1. Check Cache (wikipedia_cache table)
  try {
    const { data: cachedData } = await supabase
      .from("wikipedia_cache")
      .select("content")
      .eq("title", city)
      .limit(1);

    if (cachedData && cachedData.length > 0) {
      console.log(`Cache hit for ${city}`);
      return cachedData[0].content.slice(0, MAX_WIKI_LENGTH);
    }
  } catch (e) {
      console.error("Error reading from wikipedia_cache:", e);
  }

  console.log(`Cache miss for ${city}. Fetching from Wikipedia.`);

  // 2. Fetch from Wikipedia API
  try {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(city)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const fullContent = data.extract?.trim() ?? null;
    
    if (fullContent) {
      // 3. Store in Cache (Do not await, runs in the background)
      supabase.from("wikipedia_cache").insert({
        title: city,
        content: fullContent
      }).then(({ error }) => {
        if (error) console.error("Error saving to cache:", error);
      });
      
      return fullContent.slice(0, MAX_WIKI_LENGTH);
    }
    
    return null;
  } catch (err) {
    console.error("Wikipedia fetch error:", err);
    return null;
  }
}

// --- Helper to build the correct Gemini 'contents' array with context (FINAL FIX) ---
function buildGeminiContents(messages: any[], wiki: string | null): any[] {
    const contents: any[] = [];
    
    // Define the System Instruction (persona) here
    const systemInstructionContent = `You are a knowledgeable and friendly AI assistant specialized in Karnataka, India. 
You provide detailed, accurate information and act as a trip planner.
Your response must be conversational and rely on the full history provided.`;

    // 1. Add Conversation History: Map frontend roles to Gemini roles
    for (const msg of messages) {
        contents.push({
            // Only use 'user' or 'model' roles
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: msg.content }]
        });
    }

    // 2. Find and modify the first user turn to inject the persona
    const firstUserTurnIndex = contents.findIndex(item => item.role === 'user');

    if (firstUserTurnIndex !== -1) {
        const firstUserTurn = contents[firstUserTurnIndex];
        
        // Prepend the persona to the very first user message.
        firstUserTurn.parts[0].text = systemInstructionContent + "\n\n" + firstUserTurn.parts[0].text;
    }
    
    // 3. Inject Wikipedia Info into the FINAL user turn for immediate context
    const lastUserTurn = contents[contents.length - 1];
    if (wiki && lastUserTurn.role === 'user') {
        const wikiContext = `(Context for this query based on location/topic: ${wiki})`;
        lastUserTurn.parts[0].text = wikiContext + "\n\n" + lastUserTurn.parts[0].text;
    }
    
    return contents;
}

// --------- Gemini API call (Non-Streaming, Conversational) -----------
async function callGemini(messages: any[], wiki: string | null) {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY is missing");

  // FIX 1: Build the structured 'contents' array (now includes system message in the first turn)
  const contents = buildGeminiContents(messages, wiki); 
  
  // NOTE: systemInstruction is NOT passed as a top-level field to avoid 400 error.

  const url = `https://generativelanguage.googleapis.com/v1/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      // FIX 2: Only pass contents and config (persona is now injected into contents[0])
      contents: contents, 
      generationConfig: {
        temperature: 0.4, 
        candidateCount: 1,
        maxOutputTokens: MAX_OUTPUT_TOKENS
      }
    }),
  });
  
  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Gemini API HTTP Error ${response.status}: ${errorBody.slice(0, 100)}...`);
  }

  const textRaw = await response.text();
  if (!textRaw) throw new Error("Gemini API returned empty response");

  let result;
  try { result = JSON.parse(textRaw); } 
  catch { throw new Error("Gemini returned invalid JSON: " + textRaw.slice(0, 100) + "..."); }

  const text = result?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;

  if (!text) {
    const finishReason = result?.candidates?.[0]?.finishReason;
    const safetyRatings = result?.candidates?.[0]?.safetyRatings;
    let diagnostic = `Gemini returned empty text (Finish Reason: ${finishReason})`;
    if (safetyRatings) {
        diagnostic += ` - Safety Block: ${JSON.stringify(safetyRatings)}`;
    }
    throw new Error(diagnostic);
  }

  return text;
}

// --------- Main Function Handler (Final Unified) -----------
serve(async (req) => {
  
  if (req.method === "OPTIONS") {
    return new Response(null, { 
        status: 204,
        headers: CORS_HEADERS 
    });
  }

  try {
    let question = "";
    let messages: any[] | undefined = undefined; 
    let rawBody: any = {};
    
    // --- INPUT PARSING: Accepts full 'messages' array from React Frontend ---
    if (req.method === "POST") {
      rawBody = await req.json();
      question = rawBody.messages?.[rawBody.messages.length - 1]?.content;
      messages = rawBody.messages; 
    } else if (req.method === "GET") {
      const url = new URL(req.url);
      question = url.searchParams.get("question") || "";
      messages = [{ role: 'user', content: question }];
      rawBody = { question: question };
    } else {
      return new Response(JSON.stringify({ error: "Method not allowed. Use GET or POST." }), {
        status: 405,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS }
      });
    }

    if (!question || !messages) throw new Error("Missing 'messages' array or last question.");

    // 2. Fetch Wikipedia data (based on the latest question)
    const wiki = await fetchWikipediaSummary(question);

    // 3. Call Gemini (Non-streaming, conversational history passed)
    const answer = await callGemini(messages, wiki);
    
    // 4. Persistence: Store the trip plan in user_trips 
    supabase.from("user_trips").insert({
      trip_input: rawBody,
      trip_plan: answer
    }).then(({ error }) => {
        if (error) console.error("Error saving trip plan:", error);
    });
    // ----------------------------------------------------------------------

    return new Response(JSON.stringify({ answer }), {
      headers: { "Content-Type": "application/json", ...CORS_HEADERS }
    });

  } catch (err) {
    console.error("Function Error:", err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...CORS_HEADERS }
    });
  }
});