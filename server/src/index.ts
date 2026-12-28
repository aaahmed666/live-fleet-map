import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { addDemoDrivers, startSimulator } from "./simulator.ts";

const config = loadConfig(process.env);
const app = await createApp(config);
if (app.fleet.size === 0) addDemoDrivers(app.fleet, config.driverCount);
const stopSimulator = startSimulator(app.fleet, config.randomEvents);
app.http.listen(config.port, () => console.log(`API on http://localhost:${config.port}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stopSimulator();
    void app.close().then(() => process.exit(0));
  });
}
