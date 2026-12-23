import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

const styles = cva("button", {
  variants: {
    variant: { primary: "button-primary", lime: "button-lime", outline: "button-outline", quiet: "button-quiet" },
    size: { default: "", large: "button-large", small: "button-small", icon: "button-icon" },
  },
  defaultVariants: { variant: "primary", size: "default" },
});

export function Button({ variant, size, asChild, className, ...props }:
    ComponentProps<"button"> & VariantProps<typeof styles> & { asChild?: boolean }) {
  const Component = asChild ? Slot : "button";
  return <Component className={styles({ variant, size, className })} {...props} />;
}
