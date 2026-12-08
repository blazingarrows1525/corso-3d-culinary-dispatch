import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background:
            "radial-gradient(circle at 85% 20%, rgba(255,107,44,0.28), transparent 45%), radial-gradient(circle at 18% 85%, rgba(34,211,166,0.2), transparent 45%), #08090c",
          color: "#f5f1e8",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "16px",
              background: "linear-gradient(135deg, #ff6b2c, #f5b942)",
              color: "#08090c",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 800,
              fontSize: "28px",
            }}
          >
            C
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: "28px", fontWeight: 700, letterSpacing: "0.04em" }}>
              CORSO
            </span>
            <span style={{ fontSize: "14px", color: "#22d3a6", letterSpacing: "0.18em" }}>
              3D CULINARY DISPATCH &amp; ML TELEMETRY
            </span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ fontSize: "54px", fontWeight: 700, lineHeight: 1.1 }}>
            Live 3D Thermal Dispatch, SHA-256 Chain &amp; 6 ML Gates
          </div>
          <div style={{ fontSize: "24px", color: "#b7b3a8", maxWidth: "960px" }}>
            WebGL dish inspection • LiDAR Proof-of-Delivery • scikit-learn GBDT + Platt + IsolationForest • AI &amp; Human Concierge
          </div>
        </div>

        <div style={{ display: "flex", gap: "24px", fontSize: "16px", color: "#22d3a6" }}>
          <span>• R² 0.9994 Thermal Regressor</span>
          <span>• ECE 0.023 Platt Delay Risk</span>
          <span>• SHA-256 Chain of Custody</span>
        </div>
      </div>
    ),
    size
  );
}
