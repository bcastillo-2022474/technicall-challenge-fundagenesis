import { type NextRequest, NextResponse } from "next/server";

const API_URL = process.env.API_URL ?? "http://localhost:4000";

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "host",
  "content-length",
]);

async function forward(request: NextRequest, path: string[]) {
  const targetUrl = new URL(path.join("/"), API_URL);
  targetUrl.search = request.nextUrl.search;

  const headers = new Headers(request.headers);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);

  const upstream = await fetch(targetUrl, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    duplex: "half",
    signal: request.signal,
    redirect: "manual",
  } as RequestInit);

  const responseHeaders = new Headers(upstream.headers);
  for (const name of HOP_BY_HOP_HEADERS) responseHeaders.delete(name);

  return new NextResponse(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

type RouteContext = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, { params }: RouteContext) {
  return forward(request, (await params).path);
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  return forward(request, (await params).path);
}

export async function PUT(request: NextRequest, { params }: RouteContext) {
  return forward(request, (await params).path);
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  return forward(request, (await params).path);
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  return forward(request, (await params).path);
}
