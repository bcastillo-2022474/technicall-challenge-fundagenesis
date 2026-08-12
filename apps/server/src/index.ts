import express from "express";
import cors from "cors";
import morgan from "morgan";
import { createExpressEndpoints } from "@ts-rest/express";
import { contract } from "@origination/contract";
import { container } from "@server/container.js";
import { buildRouter } from "@server/transport/http/router.js";
import { handleChatAnalyze } from "@server/transport/http/chat-stream.js";

const app = express();
app.use(cors());
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
app.use(express.json());

createExpressEndpoints(contract, buildRouter(container), app);

// SSE streaming is not part of the ts-rest contract -- a single JSON
// request/response doesn't model a server-sent event stream, so this route
// is wired directly against Express, sharing the same container.
app.post("/chat/analizar", (req, res) => {
  void handleChatAnalyze(container, req, res);
});

const PORT = Number(process.env.PORT ?? 4000);
app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
});
