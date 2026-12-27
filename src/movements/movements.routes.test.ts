import request from "supertest";
import { expect, test } from "vitest";
import { type App, sendBodyAfter, setUpBothRoles } from "../testing/app.ts";

/** Signs in both roles and adds the product 1, which has no movements. */
async function setUp() {
  const context = await setUpBothRoles();
  await request(context.app)
    .post("/products")
    .auth(context.admin, { type: "bearer" })
    .send({ name: "Green tea", sku: "tea-1", unit: "pcs" })
    .expect(201);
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
    await request(app)
      .post("/products")
      .auth(admin, { type: "bearer" })
      .send({ name: "Black tea", sku, unit: "g" })
      .expect(201);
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
