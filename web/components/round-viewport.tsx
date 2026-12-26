import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function RoundViewport({
  lanes,
  children,
}: {
  lanes: { id: string; label: string }[];
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    function measure() {
      if (!el) return;
      const left = el.scrollLeft > 1,
        right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdges((old) =>
        old.left === left && old.right === right ? old : { left, right },
      );
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.querySelectorAll(".bracket-rounds").forEach((n) => observer.observe(n));
    el.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [lanes]);
  const scroll = (direction: number) => {
    const el = ref.current;
    if (!el) return;
    const cols = el.querySelectorAll<HTMLElement>(
      ".bracket-lane:first-child .bracket-round",
    );
    const step =
      cols.length > 1
        ? cols[1].offsetLeft - cols[0].offsetLeft
        : el.clientWidth;
    el.scrollBy({
      left: step * direction,
      // Shared lanes need an immediate step so a pending scroll cannot
      // carry a new stage past its first round.
      behavior:
        lanes.length > 1 ||
        document.documentElement.dataset.input === "keyboard" ||
        matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
    });
  };
  return (
    <>
      {(lanes.length > 1 || edges.left || edges.right) && (
        <div className="round-tools">
          {lanes.length > 1 && (
            <div className="lane-jumps" role="group" aria-label="Jump to stage">
              {lanes.map((l, i) => (
                <Button
                  key={l.id}
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const el = ref.current;
                    if (!el) return;
                    const title =
                      el.querySelectorAll<HTMLElement>(".bracket-lane h3")[i];
                    title?.focus({ preventScroll: true });
                    title?.scrollIntoView({
                      block: "start",
                      inline: "start",
                      behavior: "instant",
                    });
                    el.scrollTo({ left: 0, behavior: "instant" });
                  }}
                >
                  {l.label}
                </Button>
              ))}
            </div>
          )}
          {(edges.left || edges.right) && (
            <div className="round-arrows">
              <Button
                size="icon"
                variant="outline"
                aria-label="Previous rounds"
                disabled={!edges.left}
                onClick={() => scroll(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon"
                variant="outline"
                aria-label="Next rounds"
                disabled={!edges.right}
                onClick={() => scroll(1)}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      )}
      <div
        ref={ref}
        className="bracket-viewport"
        role="region"
        aria-label="Tournament rounds"
        tabIndex={0}
      >
        {children}
      </div>
    </>
  );
}
