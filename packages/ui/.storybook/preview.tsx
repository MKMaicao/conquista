import type { Preview } from "@storybook/react";
import "../src/styles.css";

const preview: Preview = {
  parameters: {
    backgrounds: { default: "command", values: [{ name: "command", value: "#030914" }] },
    controls: { matchers: { color: /(background|color)$/i, date: /Date$/i } },
    a11y: { config: { rules: [{ id: "color-contrast", enabled: true }] } },
  },
  decorators: [(Story) => <div style={{ maxWidth: 760, padding: 32 }}><Story /></div>],
};

export default preview;
