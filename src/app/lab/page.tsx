"use client";
import { useState } from "react";
import { PhotoLens } from "@/components/photo/PhotoLens";
import { CityMap } from "@/components/city/CityMap";
import { IngredientCounter } from "@/components/counter/IngredientCounter";
import type { CityCamera } from "@/components/city/CityScene";
export default function Lab() {
  const [cam, setCam] = useState<CityCamera>("overview");
  const [p, setP] = useState(0.4);
  return (
    <div>
      <PhotoLens className="h-screen" photoUrl="/food/hero-wide-2000.webp" mapUrl="/food/hero-wide-map.webp" label="x" serveC={70.5} ambientC={6} drift rest={[0.62, 0.45]} focal={[0.5, 0.4]}>
        <img src="/food/hero-wide-2000.webp" alt="" />
      </PhotoLens>
      <div id="k"><IngredientCounter dishes={[]} /></div>
      <div id="c" className="h-screen"><CityMap className="h-screen" label="m" description="d" from={[40.7391, -73.9896]} to={[40.7195, -74.0089]} progress={p} camera={cam} tempAt={(t) => 70 - t * 9}
        pins={[{ id: "k", lat: 40.7391, lng: -73.9896, label: "Kurogane", photo: "/food/item-ramen-black-320.webp" }, { id: "d", lat: 40.7195, lng: -74.0089, label: "Your door", tone: "door" }]} /></div>
      {(["overview", "follow", "door"] as const).map((c) => <button key={c} id={c} onClick={() => setCam(c)}>{c}</button>)}<input id="p" value={p} onChange={(e) => setP(Number(e.target.value))} />
    </div>
  );
}
