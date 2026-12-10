const UPLOAD_LIMIT = 21 * 1024 * 1024;

async function forward(request: Request, resource: string) {
  const contentLength = Number(request.headers.get("content-length"));
  if (contentLength > UPLOAD_LIMIT) {
    return Response.json({ detail: "Upload a book up to 20 MB." }, { status: 413 });
  }

  const backend = process.env.BACKEND_URL || "http://127.0.0.1:8000";
  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  const cookie = request.headers.get("cookie");
  if (contentType) headers.set("Content-Type", contentType);
  if (cookie) headers.set("Cookie", cookie);
  if (contentLength > 0) headers.set("Content-Length", String(contentLength));

  const options: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    cache: "no-store",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(300_000)]),
  };
  if (request.body) {
    options.body = request.body;
    options.duplex = "half";
  }

  try {
    const target = new URL(`/api/${resource}`, backend);
    target.search = new URL(request.url).search;
    const upstream = await fetch(target, options);
    const responseHeaders = new Headers({
      "Content-Type": upstream.headers.get("content-type") || "application/json",
      "Cache-Control": "no-store",
    });
    for (const name of ["Content-Disposition", "X-Content-Type-Options", "Cross-Origin-Resource-Policy"]) {
      const value = upstream.headers.get(name);
      if (value !== null) responseHeaders.set(name, value);
    }
    upstream.headers.getSetCookie().forEach((item) => responseHeaders.append("Set-Cookie", item));
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      { detail: "The book service did not respond. Check that the backend is running and try again." },
      { status: 502 },
    );
  }
}

type RouteContext = { params: Promise<{ resource: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  const { resource } = await params;
  if (["library", "book-passages", "book-file", "session", "classroom", "assignment", "student-tutor", "published-mind-map"].includes(resource)) {
    return forward(request, resource);
  }
  return new Response(null, { status: 404 });
}

export async function POST(request: Request, { params }: RouteContext) {
  const { resource } = await params;
  const origin = request.headers.get("origin");
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== request.headers.get("host"))) {
    return Response.json({ detail: "This request must come from Lesson Studio." }, { status: 403 });
  }
  if (["books", "book-grade", "generate", "translate", "tutor", "transcribe", "sign-in", "sign-out", "publish-quiz", "submit-quiz",
    "student-tutor", "student-simulation", "student-transcribe", "student-coach-wake", "student-coach-speech", "tutor-sharing",
    "publish-mind-map", "mind-map-explanation"].includes(resource)) {
    return forward(request, resource);
  }
  return new Response(null, { status: 404 });
}
