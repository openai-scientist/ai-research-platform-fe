"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { REGEXP_ONLY_DIGITS } from "input-otp";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import apiService from "@/lib/api/core";
import { fetchAuth } from "@/lib/api/services/fetch-auth";

const CODE_LENGTH = 6;
const SLOTS = [0, 1, 2, 3, 4, 5];

const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Please try again.";

/**
 * Asks the signed-in person for an emailed code when a sensitive action (locking a plan, accepting a locked stage,
 * changing who may see data) needs a recent sign-in. The API client calls it, waits for the answer, and sends the
 * refused request again once the code is confirmed; cancelling leaves the action unsent.
 */
export function ReauthDialog() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const pending = useRef<Promise<boolean> | null>(null);
  const settle = useRef<((confirmed: boolean) => void) | null>(null);

  const sendCode = useCallback(async () => {
    setSending(true);
    try {
      const sent = await fetchAuth.startReauth();
      setEmail(sent.email);
      setResendIn(sent.resend_after_seconds);
    } catch (error) {
      toast.error(message(error));
    } finally {
      setSending(false);
    }
  }, []);

  const finish = useCallback((confirmed: boolean) => {
    setOpen(false);
    setCode("");
    settle.current?.(confirmed);
    settle.current = null;
    pending.current = null;
  }, []);

  useEffect(() => {
    // several refused requests at once share one confirmation
    apiService.setReauthHandler(() => {
      if (pending.current !== null) return pending.current;
      pending.current = new Promise<boolean>((resolve) => {
        settle.current = resolve;
      });
      setOpen(true);
      void sendCode();
      return pending.current;
    });
    return () => apiService.setReauthHandler(null);
  }, [sendCode]);

  useEffect(() => {
    if (!open || resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((left) => left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [open, resendIn]);

  async function verify(value = code) {
    if (value.length !== CODE_LENGTH || verifying) return;
    setVerifying(true);
    try {
      await fetchAuth.verifyReauth(value);
      finish(true);
    } catch (error) {
      setCode("");
      toast.error(message(error));
    } finally {
      setVerifying(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && finish(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Confirm it's you</DialogTitle>
          <DialogDescription>
            {email
              ? `This action needs a recent sign-in. Enter the 6-digit code sent to ${email}.`
              : "This action needs a recent sign-in. Sending a code to your email…"}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col items-center gap-3 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            void verify();
          }}
        >
          <InputOTP
            value={code}
            onChange={setCode}
            maxLength={CODE_LENGTH}
            pattern={REGEXP_ONLY_DIGITS}
            autoComplete="one-time-code"
            autoFocus
            disabled={verifying}
            onComplete={(value: string) => void verify(value)}
            aria-label="Verification code"
            containerClassName="justify-center"
          >
            <InputOTPGroup>
              {SLOTS.map((slot) => (
                <InputOTPSlot key={slot} index={slot} className="size-11 text-lg" />
              ))}
            </InputOTPGroup>
          </InputOTP>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="text-muted-foreground"
            disabled={sending || resendIn > 0}
            onClick={() => void sendCode()}
          >
            {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
          </Button>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => finish(false)} disabled={verifying}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void verify()} disabled={code.length !== CODE_LENGTH || verifying}>
            {verifying ? "Confirming…" : "Confirm"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
