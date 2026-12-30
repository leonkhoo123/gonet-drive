import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "./dialog";

describe("DialogContent mobile corners", () => {
  it("uses the mobile theme pill radius by default and preserves desktop radius at md", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Test dialog</DialogTitle>
        </DialogContent>
      </Dialog>,
    );

    const content = screen.getByRole("dialog");
    expect(content).toHaveClass("rounded-3xl", "md:rounded-lg");
    expect(content).not.toHaveClass("rounded-lg");
  });
});
