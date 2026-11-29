import { expect, test } from "vitest";

import { lookInTheSharedFrame } from "./shared-frame";

function afterTheNextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      setTimeout(resolve);
    });
  });
}

test("runs every waiting look before the page updates for any of them", async () => {
  const order: string[] = [];
  lookInTheSharedFrame(() => {
    order.push("first look");
    queueMicrotask(() => order.push("first look's update"));
  });
  lookInTheSharedFrame(() => {
    order.push("second look");
  });

  await afterTheNextFrame();

  expect(order).toEqual(["first look", "second look", "first look's update"]);
});

test("runs a look asked for twice in one frame once", async () => {
  let looks = 0;
  const look = () => {
    looks += 1;
  };
  lookInTheSharedFrame(look);
  lookInTheSharedFrame(look);

  await afterTheNextFrame();

  expect(looks).toBe(1);
});

test("leaves out a look that stopped waiting before the frame", async () => {
  let looks = 0;
  const stopWaiting = lookInTheSharedFrame(() => {
    looks += 1;
  });

  stopWaiting();
  await afterTheNextFrame();

  expect(looks).toBe(0);
});

test("hands the looks of one frame the same reading of the page's scales", async () => {
  const readings = new Set<unknown>();
  lookInTheSharedFrame((scales) => {
    readings.add(scales);
  });
  lookInTheSharedFrame((scales) => {
    readings.add(scales);
  });

  await afterTheNextFrame();

  expect(readings.size).toBe(1);
});

test("runs a look asked for again in a later frame", async () => {
  let looks = 0;
  const look = () => {
    looks += 1;
  };
  lookInTheSharedFrame(look);
  await afterTheNextFrame();

  lookInTheSharedFrame(look);
  await afterTheNextFrame();

  expect(looks).toBe(2);
});

test("runs a look asked for while the frame's looks run in that same frame", async () => {
  const order: string[] = [];
  lookInTheSharedFrame(() => {
    order.push("first look");
    lookInTheSharedFrame(() => {
      order.push("look asked for meanwhile");
    });
  });

  await afterTheNextFrame();

  expect(order).toEqual(["first look", "look asked for meanwhile"]);
});

test("goes on running looks in later frames after one throws", async () => {
  const failed = Promise.withResolvers<void>();
  const settle = (event: ErrorEvent) => {
    event.preventDefault();
    failed.resolve();
  };
  window.addEventListener("error", settle, { once: true });
  lookInTheSharedFrame(() => {
    throw new Error("a look that fails");
  });
  await failed.promise;
  await afterTheNextFrame();

  let looks = 0;
  lookInTheSharedFrame(() => {
    looks += 1;
  });
  await afterTheNextFrame();

  expect(looks).toBe(1);
});
