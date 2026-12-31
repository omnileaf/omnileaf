import plugin from "tailwindcss/plugin";

const IN_PHONE_FORM =
  ":where([data-phone-form], [data-phone-form] :not([data-own-form], [data-own-form] *))";
const PASSED_BY_A_TURNED_PHONE = ["medium", "expanded"] as const;

/** The stylesheet's width variants, which read a page held in the phone's form as narrow however wide it is, and keep the place in the cascade Tailwind gives them. */
export default plugin((tailwind) => {
  const passed = new Map<string, string>(
    PASSED_BY_A_TURNED_PHONE.map((name) => [
      tailwind.theme(`screens.${name}`) as string,
      name,
    ]),
  );
  tailwind.matchVariant(
    "max",
    (width) => {
      const isNarrower = `@media (width < ${width})`;
      return passed.has(width) ? [isNarrower, `&${IN_PHONE_FORM}`] : isNarrower;
    },
    { values: tailwind.theme("screens") as Record<string, string> },
  );
  for (const [width, name] of passed) {
    tailwind.addVariant(name, {
      [`@media (width >= ${width})`]: {
        [`&:not(${IN_PHONE_FORM})`]: "@slot",
      },
    });
  }
});
