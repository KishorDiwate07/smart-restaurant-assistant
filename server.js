import express from "express";
import dotenv from "dotenv";
import path from "path";
import { z } from "zod";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { DynamicStructuredTool } from "@langchain/core/tools";

dotenv.config();

const port = 3000;
const app = express();

app.use(express.json({ strict: false }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

const __dirname = path.resolve();

const googleApiKey = process.env.GOOGLE_API_KEY?.trim();

const model = new ChatGoogleGenerativeAI({
  model: "models/gemini-2.5-flash",
  maxOutputTokens: 2048,
  temperature: 0.7,
  apiKey: googleApiKey,
});

const getMenuTool = new DynamicStructuredTool({
  name: "get_menu",
  description: "Get the restaurant menu for breakfast, lunch, or dinner.",
  schema: z.object({
    category: z.string().describe("Menu category such as breakfast, lunch, or dinner"),
  }),
  func: async ({ category }) => {
    const menus = {
      breakfast: "Aloo paratha, poha, idli sambar",
      lunch: "Paneer tikka, dal makhani, roti",
      dinner: "Chicken biryani, naan, raita",
    };

    const normalizedCategory = category?.toLowerCase();
    return menus[normalizedCategory] || `Sorry, we do not have a ${category} menu available.`;
  },
});

async function runAgent(message) {
  const lowerMessage = message.toLowerCase();
  const maxIterations = 5;
  
  console.log("Verbose trace: starting request");
  console.log("Verbose trace: maxIterations =", maxIterations);
  console.log("Verbose trace: user message =", message);

  if (lowerMessage.includes("breakfast") || lowerMessage.includes("lunch") || lowerMessage.includes("dinner")) {
    const category = lowerMessage.includes("breakfast")
      ? "breakfast"
      : lowerMessage.includes("lunch")
        ? "lunch"
        : "dinner";

    console.log("Verbose trace: menu tool selected for category =", category);
    const toolResult = await getMenuTool.invoke({ category });
    console.log("Verbose trace: tool result =", toolResult);
    return {
      reply: toolResult,
      returnIntermediateSteps: [{ observation: toolResult }],
      data: toolResult,
    };
  }

  if (!googleApiKey) {
    console.log("No GOOGLE_API_KEY found; using fallback message.");
    return {
      reply: "Please set GOOGLE_API_KEY in your .env file to use the AI assistant.",
      returnIntermediateSteps: [{ observation: "No API key configured" }],
      data: "No API key configured",
    };
  }

  console.log("Verbose trace: calling model");
  const response = await model.invoke(`You are a restaurant assistant. Answer this user request briefly: ${message}`);
  console.log("Verbose trace: model response =", response);
  const replyText = response.content ?? response.toString();
  return {
    reply: replyText,
    returnIntermediateSteps: [{ observation: replyText }],
    data: replyText,
  };
}

app.post("/api/chat", async (req, res) => {
  try {
    const message = typeof req.body === "string"
      ? req.body
      : req.body?.message;

    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ reply: "Please enter a message." });
    }

    console.log("User input:", message);
    const result = await runAgent(message);
    const reply = result?.reply ?? "";
    const data = result?.returnIntermediateSteps?.[0]?.observation ?? result?.data ?? "";
    return res.json({ reply, returnIntermediateSteps: true, data });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ reply: "Something went wrong while processing your request." });
  }
});

app.use((err, req, res, next) => {
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ reply: "The request body was not valid JSON." });
  }
  next(err);
});

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(port, () => {
  console.log(`server is running on port http://localhost:${port}`);
  console.log("Verbose startup check: server initialized");
  console.log("Environment GOOGLE_API_KEY present:", Boolean(googleApiKey));
});
