import rootConfig from "../../eslint.config.js";

export default [
  ...rootConfig,
  {
    ignores: ["next-env.d.ts", ".next/**"],
  },
];
