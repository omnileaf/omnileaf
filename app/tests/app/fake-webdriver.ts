import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

import { onTestFinished } from "vitest";

export const ELEMENT_KEY = "element-6066-11e4-a52e-4f735466cecf";

export function reply(
  response: ServerResponse,
  status: number,
  value: unknown,
) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({ value }));
}

type Handler = (route: string, response: ServerResponse, body: string) => void;

const SESSION_TIMEOUTS = /^POST \/session\/[^/]+\/timeouts$/;

async function bodyOf(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString();
}

export async function serve(
  handle: Handler,
  timeoutsSet: unknown[] = [],
): Promise<URL> {
  const server = createServer((request: IncomingMessage, response) => {
    const route = `${request.method ?? ""} ${request.url ?? ""}`;
    void bodyOf(request).then((body) => {
      if (SESSION_TIMEOUTS.test(route)) {
        timeoutsSet.push(JSON.parse(body));
        reply(response, 200, null);
      } else {
        handle(route, response, body);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(
    () =>
      new Promise((resolve) =>
        server.close(() => {
          resolve();
        }),
      ),
  );
  const { port } = server.address() as AddressInfo;
  return new URL(`http://127.0.0.1:${String(port)}/`);
}

export function serverShowing(
  page: Readonly<Record<string, unknown>>,
  failures: Readonly<Record<string, string>> = {},
): Promise<URL> {
  return serve((route, response) => {
    const failure = failures[route];
    if (failure !== undefined) {
      reply(response, 404, { error: failure, message: "" });
    } else if (route in page) {
      reply(response, 200, page[route]);
    } else {
      reply(response, 404, { error: "no such element", message: "" });
    }
  });
}
