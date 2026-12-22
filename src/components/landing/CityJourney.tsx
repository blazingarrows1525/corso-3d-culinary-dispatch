"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CityMap } from "@/components/city/CityMap";
import { useCityNow } from "@/components/city/useCityNow";
import { rideFraction, streetAt, type CityRoute } from "@/lib/city/geo";
import { temperatureAfter, thermalCss } from "@/lib/thermal";

const RIDE_KMH = 16;

/** Scroll drives one real delivery across a real map of Manhattan. */
export function CityJourney({
  dishName,
  dishPhotoUrl,
  kitchen,
  serveC,
}: {
  dishName: string;
  dishPhotoUrl: string;
  kitchen: { name: string; lat: number; lng: number };
  serveC: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const [t, setT] = useState(0);
  const [route, setRoute] = useState<CityRoute | null>(null);
  const now = useCityNow();
  const ambient = now?.tempC ?? 12;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let queued = 0;
    const read = () => {
      queued = 0;
      const box = el.getBoundingClientRect();
      const next = Math.min(1, Math.max(0, -box.top / Math.max(1, box.height - window.innerHeight)));
      setT((prev) => (Math.abs(prev - next) < 0.0008 ? prev : next));
    };
    const onScroll = () => {
      if (!queued) queued = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(queued);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const km = (route?.lengthM ?? 3100) / 1000;
  const minutes = (km / RIDE_KMH) * 60;
  const ride = rideFraction(t);
  const tempAt = useCallback((f: number) => temperatureAfter(serveC, ambient, f * minutes, true), [serveC, ambient, minutes]);
  const temp = tempAt(ride);
  const street = route ? streetAt(route, ride) : null;
  const longest = route ? [...route.streets].sort((a, b) => b.metres - a.metres)[0] : null;
  const status = ride <= 0 ? `At ${kitchen.name}` : ride >= 1 ? "At your door" : street ? `On ${street}` : "On the way";

  return (
    <section id="journey" ref={ref} className="journey on-dark" aria-label="A delivery across Manhattan">
      <div className="journey-stage">
        <CityMap
          className="h-full"
          controls={false}
          courierTag={false}
          journey={t}
          from={[kitchen.lat, kitchen.lng]}
          to={[40.7166, -74.0087]}
          tempAt={tempAt}
          onRoute={setRoute}
          label="Delivery route in 3D"
          description={`A rider carries ${dishName} from ${kitchen.name} to a door in Tribeca, ${km.toFixed(1)} kilometres through real Manhattan streets.`}
          pins={[
            { id: "kitchen", lat: kitchen.lat, lng: kitchen.lng, label: kitchen.name, photo: dishPhotoUrl },
            { id: "door", lat: 40.7166, lng: -74.0087, label: "Your door", tone: "door" },
          ]}
          fallback={
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/food/nyc-dusk-1200.webp" alt="" loading="lazy" className="h-full w-full object-cover" />
          }
        />
        <div className="journey-hud" aria-hidden="true">
          <span className="journey-swatch" style={{ background: thermalCss(temp) }} />
          <span className="reading journey-temp">{temp.toFixed(1)}°</span>
          <span className="journey-where">
            {status}
            <br />
            {Math.round(ride * minutes)} min, {(ride * km).toFixed(1)} km
          </span>
        </div>
      </div>

      <ol className="journey-steps">
        <li>
          <div className="journey-card">
            <h2 className="title-md">The lid closes at {serveC} °C</h2>
            <p>A sensor inside the box starts writing the temperature down, and a paper seal goes across the lid.</p>
          </div>
        </li>
        <li>
          <div className="journey-card">
            <h2 className="title-md">Then it is out in {now?.available ? `${Math.round(ambient)} °C` : "the cold"}</h2>
            <p>
              {longest
                ? `${km.toFixed(1)} km to go, most of it down ${longest.name}. These are the real buildings, under the light and weather New York has right now.`
                : "These are the real buildings, under the light and weather New York has right now."}
            </p>
          </div>
        </li>
        <li>
          <div className="journey-card">
            <h2 className="title-md">You can see what we see</h2>
            <p>The rider, the street and the reading are on your phone the whole way. If the number drops too fast, the order is flagged here too.</p>
          </div>
        </li>
        <li>
          <div className="journey-card">
            <h2 className="title-md">About {Math.round(tempAt(1))} °C at your door</h2>
            <p>Check the last reading, check the seal, give the rider your code. If either looks wrong, tell us before you open it.</p>
          </div>
        </li>
      </ol>
    </section>
  );
}
