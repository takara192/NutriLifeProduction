import { startServer } from "./server.ts";
import { loadIntegratedApi } from "./integration/load-api.ts";

startServer(await loadIntegratedApi());
