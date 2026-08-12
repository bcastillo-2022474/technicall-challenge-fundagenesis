import express from "express";
import cors from "cors";
import morgan from "morgan";
import { createExpressEndpoints } from "@ts-rest/express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { contract } from "@origination/contract";
import { container } from "@server/container.js";
import { buildRouter } from "@server/transport/http/router.js";
import { handleChatAnalyze } from "@server/transport/http/chat-stream.js";
import { buildMcpServer } from "@server/transport/mcp/server.js";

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

// MCP transport (5.4, optional): exposes the same use cases mounted behind
// HTTP above as MCP tools. Stateless mode -- one McpServer + transport pair
// per request, no session continuity expected between calls, matching how
// every tool call here is already independent against SQLite.
app.post("/mcp", async (req, res) => {
  const server = buildMcpServer(container);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

const PORT = Number(process.env.PORT ?? 4000);
app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
});
