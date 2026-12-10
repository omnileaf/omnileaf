const CANCEL = "::-webkit-search-cancel-button";

function hidingSelectors(rules: CSSRuleList, parent: string): string[] {
  return [...rules].flatMap((rule) => {
    if (rule instanceof CSSStyleRule) {
      const selector =
        parent === ""
          ? rule.selectorText
          : rule.selectorText.includes("&")
            ? rule.selectorText.replaceAll("&", `:is(${parent})`)
            : `:is(${parent}) ${rule.selectorText}`;
      const own =
        selector.includes(CANCEL) && rule.style.display === "none"
          ? [selector.replaceAll(CANCEL, "")]
          : [];
      return [...own, ...hidingSelectors(rule.cssRules, selector)];
    }
    return rule instanceof CSSGroupingRule
      ? hidingSelectors(rule.cssRules, parent)
      : [];
  });
}

/** Whether the page's own style sheets hide the web view's clear button of this search field. */
export function hidesSearchCancel(field: Element): boolean {
  const selectors = [...document.styleSheets].flatMap((sheet) =>
    hidingSelectors(sheet.cssRules, ""),
  );
  return selectors.some((selector) => field.matches(selector));
}
