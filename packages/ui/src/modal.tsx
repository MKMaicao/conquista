"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

export type ModalProps = { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: ReactNode; dismissible?: boolean; size?: "sm" | "md" | "lg"; className?: string };
export function Modal({ open, onOpenChange, title, description, children, dismissible = true, size = "md", className }: ModalProps) {
  const reduceMotion = useReducedMotion();
  const preventDismiss = (event: { preventDefault(): void }) => { if (!dismissible) event.preventDefault(); };
  return <Dialog.Root open={open} onOpenChange={onOpenChange}><AnimatePresence>{open && <Dialog.Portal forceMount><Dialog.Overlay asChild><motion.div className="cq-modal__overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .16 }} /></Dialog.Overlay><Dialog.Content asChild onEscapeKeyDown={preventDismiss} onPointerDownOutside={preventDismiss} onInteractOutside={preventDismiss}><motion.div className={clsx("cq-modal", size !== "md" && `cq-modal--${size}`, className)} initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduceMotion ? 0 : 8 }} transition={{ duration: .22, ease: [.2, .7, .2, 1] }}><div className="cq-modal__signal" aria-hidden="true" /><Dialog.Title className="cq-modal__title">{title}</Dialog.Title>{description && <Dialog.Description className="cq-modal__description">{description}</Dialog.Description>}<div className="cq-modal__body">{children}</div>{dismissible && <Dialog.Close className="cq-modal__close" aria-label="Fechar modal">×</Dialog.Close>}</motion.div></Dialog.Content></Dialog.Portal>}</AnimatePresence></Dialog.Root>;
}

export { Modal as GameModal };
