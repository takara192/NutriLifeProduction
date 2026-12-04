import { accountIdentity } from "../../integration/account-session.ts";
import { readActiveGoal, readProfile } from "./goals.js";

export function createAccountAccess(database, auth) {
  const accountId = (id) => id.replaceAll("-", "");
  return {
    async verify({ headers }) {
      const request = { get: (key) => headers[key === "cookie" ? "Cookie" : "Authorization"] };
      const session = await auth.identify(request);
      if (!session) return null;
      await auth.touchSession(session);
      const user = await database("users").where({ id: session.user_id }).first("id");
      return user ? accountIdentity(user.id) : null;
    },
    profile: (id) => readProfile(database, accountId(id)),
    activeGoal: (id, date) => readActiveGoal(database, accountId(id), date),
  };
}
