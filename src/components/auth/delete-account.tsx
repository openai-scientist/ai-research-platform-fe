"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { notifyAuthError } from "@/lib/auth/form-errors";

/** Deletes the signed-in person's own account, once they have typed its email address. */
export function DeleteAccount({
  email,
  disabled,
  onBusyChange,
}: {
  email: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const { deleteAccount } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  const handleOpenChange = (next: boolean) => {
    if (deleting) return;
    setOpen(next);
    if (!next) setTyped("");
  };

  async function confirm() {
    if (!matches || deleting) return;
    setDeleting(true);
    onBusyChange(true);
    try {
      await deleteAccount();
      setOpen(false);
    } catch (error) {
      notifyAuthError(error);
    } finally {
      setDeleting(false);
      onBusyChange(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <div className="flex flex-col gap-1">
        <p className="font-medium text-sm">Delete account</p>
        <p className="text-muted-foreground text-sm">
          Delete or hand over the projects you own first. What you added to other people's projects stays there under
          "Deleted user".
        </p>
      </div>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild>
          <Button variant="destructive" disabled={disabled}>
            Delete account
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-md" showCloseButton={!deleting}>
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              Your name, email and picture are erased, you leave every project and you are signed out on all devices.
              This can't be undone.
            </DialogDescription>
          </DialogHeader>
          <form
            id="delete-account"
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            <label htmlFor="delete-account-email" className="text-sm">
              Type <span className="select-all break-all font-medium">{email}</span> to confirm.
            </label>
            <Input
              id="delete-account-email"
              value={typed}
              disabled={deleting}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </form>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={deleting}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" form="delete-account" variant="destructive" disabled={!matches || deleting}>
              {deleting ? "Deleting..." : "Delete account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
