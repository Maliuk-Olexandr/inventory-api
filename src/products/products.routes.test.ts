import request from "supertest";
import { expect, test } from "vitest";
import {
  type App,
  getToken,
  sendBodyAfter,
  setUp as setUpApp,
} from "../testing/app.ts";

const newProduct = { name: "Green tea", sku: "tea-1", unit: "pcs" };

const ivan = {
  username: "ivan",
  name: "Ivan Bondar",
  role: "storekeeper",
  password: "battery staple",
};

/** Creates an administrator and a storekeeper and signs them in. */
async function setUp() {
  const { app } = await setUpApp();
  const admin = await getToken(app);
  await request(app)
    .post("/employees")
    .auth(admin, { type: "bearer" })
    .send(ivan)
    .expect(201);
  return { app, admin, storekeeper: await getToken(app, ivan) };
}

function addProduct(app: App, token: string, body?: object) {
  return request(app)
    .post("/products")
    .auth(token, { type: "bearer" })
    .send(body);
}

function get(app: App, token: string, path: string) {
  return request(app).get(path).auth(token, { type: "bearer" });
}

test.each(["admin", "storekeeper"] as const)(
  "an employee with the role %s adds a product",
  async (role) => {
    const { app, [role]: token } = await setUp();

    const response = await addProduct(app, token, {
      ...newProduct,
      name: " Green tea ",
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: 1,
      sku: "TEA-1",
      name: "Green tea",
      unit: "pcs",
      active: true,
      createdAt: expect.any(String),
    });
  },
);

test.each(["admin", "storekeeper"] as const)(
  "an employee with the role %s lists all products ordered by id and views one",
  async (role) => {
    const { app, admin, [role]: token } = await setUp();
    // Added in an order that differs from the order of the SKUs.
    const { body: tea } = await addProduct(app, admin, newProduct);
    const { body: coffee } = await addProduct(app, admin, {
      name: "Coffee",
      sku: "coffee-1",
      unit: "g",
    });

    const list = await get(app, token, "/products");
    const one = await get(app, token, "/products/2");

    expect(list.status).toBe(200);
    expect(list.body).toEqual([tea, coffee]);
    expect(one.status).toBe(200);
    expect(one.body).toEqual(coffee);
  },
);

test("the list is empty when there are no products", async () => {
  const { app, storekeeper } = await setUp();

  const response = await get(app, storekeeper, "/products");

  expect(response.status).toBe(200);
  expect(response.body).toEqual([]);
});

test.each(["2", "0", "1.0", "tea-1", "99999999999999999999"])(
  "the product %s, which does not exist, responds 404",
  async (id) => {
    const { app, storekeeper } = await setUp();
    await addProduct(app, storekeeper, newProduct);

    const response = await get(app, storekeeper, `/products/${id}`);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "PRODUCT_NOT_FOUND", message: "Product not found" },
    });
  },
);

test("every product endpoint responds 401 without a valid session", async () => {
  const { app, storekeeper } = await setUp();
  await addProduct(app, storekeeper, newProduct);

  const responses = [
    await addProduct(app, "wrong", { ...newProduct, sku: "tea-2" }),
    await get(app, "wrong", "/products"),
    await get(app, "wrong", "/products/1"),
  ];

  for (const response of responses) {
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  }
  expect((await get(app, storekeeper, "/products")).body).toHaveLength(1);
});

test("a SKU taken in another letter case responds 409 and adds nothing", async () => {
  const { app, storekeeper } = await setUp();
  const { body: product } = await addProduct(app, storekeeper, newProduct);

  const response = await addProduct(app, storekeeper, {
    name: "Black tea",
    sku: "Tea-1",
    unit: "g",
  });

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: { code: "SKU_TAKEN", message: 'SKU "TEA-1" is already taken' },
  });
  expect((await get(app, storekeeper, "/products")).body).toEqual([product]);
});

test("two products can have the same name", async () => {
  const { app, storekeeper } = await setUp();
  await addProduct(app, storekeeper, newProduct);

  const response = await addProduct(app, storekeeper, {
    ...newProduct,
    sku: "tea-2",
  });

  expect(response.status).toBe(201);
  expect(response.body).toMatchObject({ name: "Green tea", sku: "TEA-2" });
});

test.each([
  ["a name of 1 character", { name: "T" }],
  ["a name of 100 characters", { name: "a".repeat(100) }],
  ["a SKU of 1 character", { sku: "7" }],
  ["a SKU of 50 characters", { sku: "A".repeat(50) }],
  ["a SKU with every allowed symbol", { sku: "A.1_B-2/C" }],
  ["the unit pcs", { unit: "pcs" }],
  ["the unit kg", { unit: "kg" }],
  ["the unit g", { unit: "g" }],
  ["the unit l", { unit: "l" }],
  ["the unit ml", { unit: "ml" }],
  ["the unit m", { unit: "m" }],
])("adding a product accepts %s", async (_case, valid) => {
  const { app, storekeeper } = await setUp();

  const response = await addProduct(app, storekeeper, {
    ...newProduct,
    ...valid,
  });

  expect(response.status).toBe(201);
  expect(response.body).toMatchObject(valid);
});

test.each([
  ["a blank name", { name: "  " }, "name"],
  ["a name of 101 characters", { name: "a".repeat(101) }, "name"],
  ["a missing name", { name: undefined }, "name"],
  ["an empty SKU", { sku: "" }, "sku"],
  ["a SKU of 51 characters", { sku: "a".repeat(51) }, "sku"],
  ["a SKU with a space", { sku: "tea 1" }, "sku"],
  ["a SKU with Cyrillic letters", { sku: "чай-1" }, "sku"],
  ["a SKU with a line break", { sku: "tea-1\n" }, "sku"],
  ["a missing SKU", { sku: undefined }, "sku"],
  ["an unknown unit", { unit: "box" }, "unit"],
  ["a unit in uppercase", { unit: "KG" }, "unit"],
  ["a missing unit", { unit: undefined }, "unit"],
])(
  "adding a product with %s responds 400 and adds nothing",
  async (_case, invalid, field) => {
    const { app, storekeeper } = await setUp();

    const response = await addProduct(app, storekeeper, {
      ...newProduct,
      ...invalid,
    });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: "BAD_REQUEST",
        message: expect.stringContaining(`${field}: `),
      },
    });
    expect((await get(app, storekeeper, "/products")).body).toEqual([]);
  },
);

test("adding a product without a body responds 400", async () => {
  const { app, storekeeper } = await setUp();

  const response = await addProduct(app, storekeeper);

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("BAD_REQUEST");
});

test("an employee who is deactivated before the body arrives gets 401 and adds no product", async () => {
  const { app, admin, storekeeper } = await setUp();

  const status = await sendBodyAfter(
    app,
    storekeeper,
    { method: "POST", path: "/products", body: newProduct },
    async () => {
      await request(app)
        .patch("/employees/2")
        .auth(admin, { type: "bearer" })
        .send({ active: false })
        .expect(200);
    },
  );

  expect(status).toBe(401);
  expect((await get(app, admin, "/products")).body).toEqual([]);
});
