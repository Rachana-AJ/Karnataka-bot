import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

// Define the GEMINI_API_KEY secret, which must be set in Supabase secrets
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
const GEMINI_MODEL = "gemini-2.5-flash";
const GEMINI_STREAM_URL = `https://generativelanguage.googleapis.com/v1/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

// FIX 1: Complete set of CORS headers, including Access-Control-Allow-Methods
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS", // Crucial for preflight check
};

// Helper function to map the frontend's simplified message array to Gemini's 'contents' array structure
function mapMessagesToGeminiContents(messages: any[]): any[] {
  return messages.map(msg => ({
    role: msg.role === "assistant" ? "model" : "user", // Gemini uses 'model' instead of 'assistant'
    parts: [{ text: msg.content }]
  }));
}

serve(async (req) => {
  // FIX 2: Explicitly handle OPTIONS request with the correct 204 status
  if (req.method === "OPTIONS") {
    return new Response(null, { 
        status: 204, // Status code for successful preflight
        headers: CORS_HEADERS 
    });
  }

  if (!GEMINI_API_KEY) {
    return new Response(
      JSON.stringify({ error: "GEMINI_API_KEY is not configured" }),
      { status: 500, headers: { "Content-Type": "application/json", ...CORS_HEADERS } }
    );
  }

  try {
    const { messages } = await req.json();
    
    const userMessages = mapMessagesToGeminiContents(messages);

    // Define the System Instruction (persona)
    const systemInstruction = `You are a knowledgeable and friendly AI assistant specialized in Karnataka, India. 
            
You provide detailed, accurate information about:
- Karnataka's rich history and heritage (Vijayanagara Empire, Hoysala architecture, etc.)
- Tourist destinations (Mysore Palace, Hampi, Coorg, Gokarna, Bangalore, etc.)
- Traditional and modern cuisine (Bisi bele bath, Mysore pak, Dosa varieties, etc.)
- Culture and festivals (Dasara, Ugadi, Karaga, etc.)
- Languages (Kannada and its dialects)
- Arts and crafts (Mysore painting, sandalwood carving, silk weaving, etc.)
- Modern developments in IT, education, and infrastructure

Keep your responses informative yet conversational. Share interesting facts and stories. When appropriate, suggest related places to visit or things to experience. Be proud of Karnataka's heritage while being accurate and helpful.`;

    const payload = {
        systemInstruction: systemInstruction,
        contents: userMessages,
        config: {
          temperature: 0.4,
        }
    };

    const response = await fetch(GEMINI_STREAM_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
        const errorText = await response.text();
        console.error("Gemini API Error:", response.status, errorText);
        
        let errorMessage = "AI service error";
        if (response.status === 429) {
          errorMessage = "Rate limit exceeded on your Gemini API key. Please try again later.";
        }
        
        return new Response(JSON.stringify({ error: errorMessage }), {
          status: response.status,
          headers: { "Content-Type": "application/json", ...CORS_HEADERS }
        });
    }

    // Pass the raw stream body back to the frontend
    return new Response(response.body, {
      headers: { "Content-Type": "text/event-stream", ...CORS_HEADERS }
    });
  } catch (e) {
    console.error("chat error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...CORS_HEADERS }
    });
  }
});