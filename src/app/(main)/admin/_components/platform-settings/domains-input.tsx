"use client";

import { useState } from "react";

import { X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { normalizeDomain } from "./platform-settings-model";

/** A list of sign-up domains: Enter or a comma adds, the chip's button removes. */
export function DomainsInput({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string[];
  onChange(value: string[]): void;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const next = [...value];
    for (const piece of draft.split(/[\s,]+/)) {
      if (!piece) continue;
      const domain = normalizeDomain(piece);
      if (!domain) {
        toast.error(`"${piece}" isn't a domain. Use a name like example.com.`, { id: "platform-settings:domain" });
        return;
      }
      if (!next.includes(domain)) next.push(domain);
    }
    onChange(next);
    setDraft("");
  };
  return (
    <>
      {value.length > 0 && (
        <ul aria-label="Allowed sign-up domains" className="flex flex-wrap gap-1.5">
          {value.map((domain) => (
            <li
              key={domain}
              className="inline-flex h-7 max-w-full items-center gap-1 rounded-md bg-muted pr-0.5 pl-2 text-sm"
            >
              <span className="truncate">{domain}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${domain}`}
                onClick={() => onChange(value.filter((item) => item !== domain))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft}
          placeholder="example.com"
          autoComplete="off"
          className="max-w-72"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              add();
            }
          }}
          onBlur={() => draft.trim() && add()}
        />
        <Button type="button" variant="outline" disabled={!draft.trim()} onClick={add}>
          Add
        </Button>
      </div>
    </>
  );
}
