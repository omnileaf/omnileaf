import { expect, test } from "vitest";

import { useAppSession } from "./app-session.ts";

const COMMAND = "app_info";
const CUSTOM_PROTOCOL_ADDRESS =
  /^(ipc:\/\/localhost|http:\/\/ipc\.localhost)\/app_info$/;

/** Tauri gives up its custom protocol for postMessage for the page's whole life once one fetch is refused, so a command after launch shows whether the launch fetches got through. */
const COMMAND_TRANSPORT = `
  const fetched = [];
  const refused = [];
  const noteRefusal = (event) => {
    refused.push(event.violatedDirective + " " + event.blockedURI);
  };
  const realFetch = window.fetch;
  window.fetch = function (input, init) {
    fetched.push(String(input instanceof Request ? input.url : input));
    return realFetch.call(this, input, init);
  };
  document.addEventListener("securitypolicyviolation", noteRefusal);
  return window.__TAURI_INTERNALS__
    .invoke("${COMMAND}")
    .finally(() => {
      window.fetch = realFetch;
      document.removeEventListener("securitypolicyviolation", noteRefusal);
    })
    .then(() => ({ fetched, refused }));
`;

const appSession = useAppSession();

test("sends commands through Tauri's custom protocol, which the content policy lets through", async () => {
  const transport = await appSession().run(COMMAND_TRANSPORT);

  expect(transport).toHaveProperty(
    "fetched",
    expect.arrayContaining([expect.stringMatching(CUSTOM_PROTOCOL_ADDRESS)]),
  );
  expect(transport).toHaveProperty("refused", []);
});
