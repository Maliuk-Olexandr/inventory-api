import request from "supertest";
import { expect, test } from "vitest";
import { type App, sendBodyAfter, setUpBothRoles } from "../testing/app.ts";

function addProduct(app: App, token: string, sku: string) {
  return request(app)
    .post("/products")
    .auth(token, { type: "bearer" })
    .send({ name: "Green tea", sku, unit: "pcs" })
    .expect(201);
}

/** Signs in both roles and adds the product 1, which has no movements. */
async function setUp() {
  const context = await setUpBothRoles();
  await addProduct(context.app, context.admin, "tea-1");
  return context;
}

function record(
  app: App,
  token: string,
  kind: "receipts" | "withdrawals",
  body?: object,
  productId: string | number = 1,
) {
  return request(app)
    .post(`/products/${productId}/${kind}`)
    .auth(token, { type: "bearer" })
    .send(body);
}

async function getStockLevel(app: App, token: string, productId = 1) {
  const response = await request(app)
    .get(`/products/${productId}`)
    .auth(token, { type: "bearer" })
    .expect(200);
  return response.body.stockLevel as number;
}

const employees = {
  admin: { id: 1, name: "Olena Koval" },
  storekeeper: { id: 2, name: "Ivan Bondar" },
};

test.each(["admin", "storekeeper"] as const)(
  "an employee with the role %s records a receipt",
  async (role) => {
    const { app, [role]: token } = await setUp();

    const response = await record(app, token, "receipts", {
      quantity: 10,
      comment: " Initial stock ",
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: 1,
      type: "receipt",
      quantity: 10,
      comment: "Initial stock",
      createdAt: expect.any(String),
      employee: employees[role],
    });
    expect(await getStockLevel(app, token)).toBe(10);
  },
);

test.each(["admin", "storekeeper"] as const)(
  "an employee with the role %s records a withdrawal without a comment",
  async (role) => {
    const { app, [role]: token } = await setUp();
    await record(app, token, "receipts", { quantity: 10 });

    const response = await record(app, token, "withdrawals", { quantity: 4 });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: 2,
      type: "withdrawal",
      quantity: 4,
      comment: null,
      createdAt: expect.any(String),
      employee: employees[role],
    });
    expect(await getStockLevel(app, token)).toBe(6);
  },
);

test("a withdrawal of the whole stock level leaves 0", async () => {
  const { app, storekeeper } = await setUp();
  await record(app, storekeeper, "receipts", { quantity: 3 });
  await record(app, storekeeper, "receipts", { quantity: 2 });

  const response = await record(app, storekeeper, "withdrawals", {
    quantity: 5,
  });

  expect(response.status).toBe(201);
  expect(await getStockLevel(app, storekeeper)).toBe(0);
});

test("a withdrawal larger than the stock level responds 409 and changes nothing", async () => {
  const { app, storekeeper } = await setUp();
  await record(app, storekeeper, "receipts", { quantity: 5 });

  const response = await record(app, storekeeper, "withdrawals", {
    quantity: 6,
  });

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: {
      code: "INSUFFICIENT_STOCK",
      message: "The stock level is 5 pcs, which is less than the quantity",
    },
  });
  expect(await getStockLevel(app, storekeeper)).toBe(5);
});

test("simultaneous withdrawals succeed only as far as the stock level allows", async () => {
  const { app, admin, storekeeper } = await setUp();
  await record(app, admin, "receipts", { quantity: 10 });

  const responses = await Promise.all(
    [admin, storekeeper, admin, storekeeper, admin].map((token) =>
      record(app, token, "withdrawals", { quantity: 3 }),
    ),
  );

  expect(responses.map(({ status }) => status).sort()).toEqual([
    201, 201, 201, 409, 409,
  ]);
  expect(await getStockLevel(app, admin)).toBe(1);
});

test("the list shows the stock level of each product from its own movements", async () => {
  const { app, admin } = await setUp();
  for (const sku of ["tea-2", "tea-3"]) {
    await addProduct(app, admin, sku);
  }
  await record(app, admin, "receipts", { quantity: 10 }, 1);
  await record(app, admin, "receipts", { quantity: 7 }, 3);
  await record(app, admin, "withdrawals", { quantity: 2 }, 3);

  const response = await request(app)
    .get("/products")
    .auth(admin, { type: "bearer" });

  expect(response.body).toMatchObject([
    { id: 1, stockLevel: 10 },
    { id: 2, stockLevel: 0 },
    { id: 3, stockLevel: 5 },
  ]);
});

test.each([
  ["a quantity of 1", { quantity: 1 }, { quantity: 1, comment: null }],
  [
    "a quantity of 1,000,000",
    { quantity: 1_000_000 },
    { quantity: 1_000_000, comment: null },
  ],
  [
    "a comment of 500 characters after trimming",
    { quantity: 1, comment: ` ${"a".repeat(500)} ` },
    { quantity: 1, comment: "a".repeat(500) },
  ],
  [
    "a blank comment as no comment",
    { quantity: 1, comment: "  " },
    { quantity: 1, comment: null },
  ],
])("a movement accepts %s", async (_case, body, expected) => {
  const { app, storekeeper } = await setUp();

  const response = await record(app, storekeeper, "receipts", body);

  expect(response.status).toBe(201);
  expect(response.body).toMatchObject(expected);
});

test.each([
  ["a quantity of 0", { quantity: 0 }, "quantity: "],
  ["a negative quantity", { quantity: -1 }, "quantity: "],
  ["a fractional quantity", { quantity: 1.5 }, "quantity: "],
  ["a quantity of 1,000,001", { quantity: 1_000_001 }, "quantity: "],
  ["a quantity in a string", { quantity: "1" }, "quantity: "],
  ["a missing quantity", {}, "quantity: "],
  [
    "a comment of 501 characters",
    { quantity: 1, comment: "a".repeat(501) },
    "comment: ",
  ],
  ["no body", undefined, "expected object"],
])(
  "a movement with %s responds 400 and records nothing",
  async (_case, body, message) => {
    const { app, storekeeper } = await setUp();
    await record(app, storekeeper, "receipts", { quantity: 5 });

    for (const kind of ["receipts", "withdrawals"] as const) {
      const response = await record(app, storekeeper, kind, body);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: {
          code: "BAD_REQUEST",
          message: expect.stringContaining(message),
        },
      });
    }
    expect(await getStockLevel(app, storekeeper)).toBe(5);
  },
);

test.each(["receipts", "withdrawals"] as const)(
  "%s of a product that does not exist respond 404",
  async (kind) => {
    const { app, storekeeper } = await setUp();

    for (const id of ["2", "tea-1"]) {
      const response = await record(
        app,
        storekeeper,
        kind,
        { quantity: 1 },
        id,
      );

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: { code: "PRODUCT_NOT_FOUND", message: "Product not found" },
      });
    }
  },
);

test("the author is the employee of the session, whatever the body says", async () => {
  const { app, storekeeper } = await setUp();

  const response = await record(app, storekeeper, "receipts", {
    quantity: 1,
    employeeId: 1,
    employee: employees.admin,
  });

  expect(response.body.employee).toEqual(employees.storekeeper);
});

test.each(["receipts", "withdrawals"] as const)(
  "%s without a valid session respond 401 and record nothing",
  async (kind) => {
    const { app, admin } = await setUp();
    await record(app, admin, "receipts", { quantity: 5 });

    const response = await record(app, "wrong", kind, { quantity: 1 });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
    expect(await getStockLevel(app, admin)).toBe(5);
  },
);

test.each(["receipts", "withdrawals"] as const)(
  "an employee who is deactivated before the body of %s arrives gets 401 and records nothing",
  async (kind) => {
    const { app, admin, storekeeper } = await setUp();
    await record(app, admin, "receipts", { quantity: 5 });

    const status = await sendBodyAfter(
      app,
      storekeeper,
      { method: "POST", path: `/products/1/${kind}`, body: { quantity: 1 } },
      async () => {
        await request(app)
          .patch("/employees/2")
          .auth(admin, { type: "bearer" })
          .send({ active: false })
          .expect(200);
      },
    );

    expect(status).toBe(401);
    expect(await getStockLevel(app, admin)).toBe(5);
  },
);

function getHistory(
  app: App,
  token: string,
  query = "",
  productId: string | number = 1,
) {
  return request(app)
    .get(`/products/${productId}/movements${query}`)
    .auth(token, { type: "bearer" });
}

test.each(["admin", "storekeeper"] as const)(
  "an employee with the role %s views the history of one product, newest first",
  async (role) => {
    const { app, admin, storekeeper, [role]: token } = await setUp();
    await addProduct(app, admin, "tea-2");
    const receipt = await record(app, admin, "receipts", {
      quantity: 10,
      comment: "Initial stock",
    });
    await record(app, admin, "receipts", { quantity: 7 }, 2);
    const withdrawal = await record(app, storekeeper, "withdrawals", {
      quantity: 4,
    });

    const response = await getHistory(app, token);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([withdrawal.body, receipt.body]);
    expect(response.body).toMatchObject([
      { id: 3, employee: employees.storekeeper },
      { id: 1, employee: employees.admin },
    ]);
  },
);

/** Records receipts with the ids from 1 to `count`. */
async function recordReceipts(app: App, token: string, count: number) {
  for (let quantity = 1; quantity <= count; quantity++) {
    await record(app, token, "receipts", { quantity }).expect(201);
  }
}

function getIds(response: { body: { id: number }[] }) {
  return response.body.map(({ id }) => id);
}

test("the history has 50 movements by default and up to 200 with a limit", async () => {
  const { app, storekeeper } = await setUp();
  await recordReceipts(app, storekeeper, 201);

  const byDefault = await getHistory(app, storekeeper);
  const one = await getHistory(app, storekeeper, "?limit=1");
  const most = await getHistory(app, storekeeper, "?limit=200");

  expect(byDefault.body).toHaveLength(50);
  expect(getIds(byDefault)[0]).toBe(201);
  expect(getIds(one)).toEqual([201]);
  expect(most.body).toHaveLength(200);
  expect(getIds(most).at(-1)).toBe(2);
});

test("the id of the last movement leads through the whole history without gaps or repeats", async () => {
  const { app, admin, storekeeper } = await setUp();
  await addProduct(app, admin, "tea-2");
  // The odd ids belong to the product 1.
  for (const productId of [1, 2, 1, 2, 1, 2, 1, 2, 1]) {
    await record(app, admin, "receipts", { quantity: 1 }, productId);
  }

  const first = await getHistory(app, storekeeper, "?limit=2");
  // A new movement does not shift the next pages.
  await record(app, admin, "receipts", { quantity: 1 });
  const second = await getHistory(app, storekeeper, "?limit=2&before=7");
  const third = await getHistory(app, storekeeper, "?limit=2&before=3");
  const end = await getHistory(app, storekeeper, "?limit=2&before=1");

  expect(getIds(first)).toEqual([9, 7]);
  expect(getIds(second)).toEqual([5, 3]);
  expect(getIds(third)).toEqual([1]);
  expect(end.status).toBe(200);
  expect(end.body).toEqual([]);
});

test.each([
  ["limit=0", "limit: "],
  ["limit=201", "limit: "],
  ["limit=-1", "limit: "],
  ["limit=1.5", "limit: "],
  ["limit=ten", "limit: "],
  ["limit=", "limit: "],
  ["limit=1&limit=2", "limit: "],
  ["before=0", "before: "],
  ["before=-1", "before: "],
  ["before=1.5", "before: "],
  ["before=last", "before: "],
  ["before=", "before: "],
  ["before=1&before=2", "before: "],
  ["before=99999999999999999999", "before: "],
])("the history with ?%s responds 400", async (query, message) => {
  const { app, storekeeper } = await setUp();

  const response = await getHistory(app, storekeeper, `?${query}`);

  expect(response.status).toBe(400);
  expect(response.body).toEqual({
    error: { code: "BAD_REQUEST", message: expect.stringContaining(message) },
  });
});

test("the history of a product without movements is empty", async () => {
  const { app, storekeeper } = await setUp();

  const response = await getHistory(app, storekeeper);

  expect(response.status).toBe(200);
  expect(response.body).toEqual([]);
});

test("the history of a product that does not exist responds 404", async () => {
  const { app, storekeeper } = await setUp();

  for (const id of ["2", "tea-1"]) {
    const response = await getHistory(app, storekeeper, "", id);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "PRODUCT_NOT_FOUND", message: "Product not found" },
    });
  }
});

test("the history without a valid session responds 401", async () => {
  const { app } = await setUp();

  const response = await getHistory(app, "wrong");

  expect(response.status).toBe(401);
  expect(response.body.error.code).toBe("UNAUTHORIZED");
});

test("the history shows a deactivated employee with their current name", async () => {
  const { app, admin, storekeeper } = await setUp();
  await record(app, storekeeper, "receipts", { quantity: 1 }).expect(201);
  await request(app)
    .patch("/employees/2")
    .auth(admin, { type: "bearer" })
    .send({ name: "Ivan Melnyk", active: false })
    .expect(200);

  const response = await getHistory(app, admin);

  expect(response.body).toMatchObject([
    { id: 1, employee: { id: 2, name: "Ivan Melnyk" } },
  ]);
});

test.each(["put", "patch", "delete"] as const)(
  "%s does not change or delete movements",
  async (method) => {
    const { app, admin } = await setUp();
    const receipt = await record(app, admin, "receipts", { quantity: 5 });

    for (const path of ["/products/1/movements", "/products/1/movements/1"]) {
      const response = await request(app)
        [method](path)
        .auth(admin, { type: "bearer" })
        .send({ quantity: 1 });

      expect(response.status).toBe(404);
    }
    expect((await getHistory(app, admin)).body).toEqual([receipt.body]);
  },
);

function setActive(app: App, token: string, active: boolean) {
  return request(app)
    .patch("/products/1")
    .auth(token, { type: "bearer" })
    .send({ active })
    .expect(200);
}

test.each(["receipts", "withdrawals"] as const)(
  "%s of a deactivated product respond 409 and record nothing",
  async (kind) => {
    const { app, storekeeper } = await setUp();
    await record(app, storekeeper, "receipts", { quantity: 5 });
    await record(app, storekeeper, "withdrawals", { quantity: 5 });
    const before = await getHistory(app, storekeeper);
    await setActive(app, storekeeper, false);

    const response = await record(app, storekeeper, kind, { quantity: 1 });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: {
        code: "PRODUCT_DEACTIVATED",
        message: "The product is deactivated",
      },
    });
    const after = await getHistory(app, storekeeper);
    expect(after.body).toHaveLength(2);
    expect(after.body).toEqual(before.body);
  },
);

test("a product that is activated again keeps its record and accepts movements", async () => {
  const { app, storekeeper } = await setUp();
  await record(app, storekeeper, "receipts", { quantity: 5 });
  await record(app, storekeeper, "withdrawals", { quantity: 5 });
  const history = await getHistory(app, storekeeper);
  const { body: deactivated } = await setActive(app, storekeeper, false);

  const { body: activated } = await setActive(app, storekeeper, true);

  expect(activated).toEqual({ ...deactivated, active: true });
  expect((await getHistory(app, storekeeper)).body).toEqual(history.body);
  const response = await record(app, storekeeper, "receipts", { quantity: 3 });
  expect(response.status).toBe(201);
  expect(await getStockLevel(app, storekeeper)).toBe(3);
});
