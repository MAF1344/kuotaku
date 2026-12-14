import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { queryClient } from "@/db/client";
import { authorize } from "@/server/authz";
import { expectAppError } from "../helpers/assert";
import { resetDb } from "../helpers/db";
import { addMembership, createOrg, createUser, ctxFor } from "../helpers/factories";

async function setup() {
  const org = await createOrg();
  const [owner, admin, staff] = await Promise.all([createUser(), createUser(), createUser()]);
  await addMembership(org.id, owner, "owner");
  await addMembership(org.id, admin, "admin");
  await addMembership(org.id, staff, "staff");

  const otherOrg = await createOrg();
  const outsider = await createUser();
  await addMembership(otherOrg.id, outsider, "owner");

  const loner = await createUser(); // user tanpa organisasi
  return { org, owner, admin, staff, outsider, loner };
}

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

describe("authorize()", () => {
  it("belum login → UNAUTHENTICATED", async () => {
    const { org } = await setup();
    await expectAppError(authorize(ctxFor(null), org.id, "registration:read"), "UNAUTHENTICATED");
  });

  it("owner organisasi lain → NOT_FOUND (bukan FORBIDDEN)", async () => {
    const { org, outsider } = await setup();
    await expectAppError(authorize(ctxFor(outsider), org.id, "registration:read"), "NOT_FOUND");
  });

  it("user tanpa organisasi → NOT_FOUND", async () => {
    const { org, loner } = await setup();
    await expectAppError(authorize(ctxFor(loner), org.id, "registration:read"), "NOT_FOUND");
  });

  it("orgId bukan UUID → NOT_FOUND, bukan error database", async () => {
    const { owner } = await setup();
    await expectAppError(authorize(ctxFor(owner), "bukan-uuid", "registration:read"), "NOT_FOUND");
  });

  it("staff tidak boleh membuat event → FORBIDDEN", async () => {
    const { org, staff } = await setup();
    await expectAppError(authorize(ctxFor(staff), org.id, "event:create"), "FORBIDDEN");
  });

  it("staff boleh check-in tiket", async () => {
    const { org, staff } = await setup();
    const m = await authorize(ctxFor(staff), org.id, "ticket:checkin");
    expect(m.role).toBe("staff");
  });

  it("admin boleh publish event, tapi tidak boleh kelola anggota", async () => {
    const { org, admin } = await setup();
    await expect(authorize(ctxFor(admin), org.id, "event:publish")).resolves.toBeTruthy();
    await expectAppError(authorize(ctxFor(admin), org.id, "org:manage_members"), "FORBIDDEN");
  });
});