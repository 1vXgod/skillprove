import { describe, expect, it } from "vitest";
import { shareUrl } from "./share-links";

describe("shareUrl", () => {
  it("puts the token in the fragment of the passport page, whatever the trailing slashes", () => {
    const token = "Ab3dEfGh1jKlMnOpQrStUvWxYz0123456789_-abcde";
    expect(shareUrl("https://web.example", token)).toBe(`https://web.example/passport#${token}`);
    expect(shareUrl("https://web.example//", token)).toBe(`https://web.example/passport#${token}`);
  });
});
