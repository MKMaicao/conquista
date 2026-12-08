import { Slot } from "@radix-ui/react-slot";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { clsx } from "clsx";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean; variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" | "lg"; icon?: ReactNode };
export function Button({ asChild, className, variant = "primary", size = "md", icon, children, ...props }: ButtonProps) {
  const classes = clsx("cq-button", `cq-button--${variant}`, size !== "md" && `cq-button--${size}`, className);
  if (asChild) return <Slot className={classes}>{children}</Slot>;
  return <button className={classes} {...props}>{icon}<span>{children}</span></button>;
}

export { Button as GameButton };
