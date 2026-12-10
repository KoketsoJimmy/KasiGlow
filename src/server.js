require("./db");
const app = require("./app");
const config = require("./config");

app.listen(config.port, () => {
  console.log(`${config.businessName} API running at http://localhost:${config.port}`);
});
