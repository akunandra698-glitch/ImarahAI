# IMARAH AI — FINAL UI/UX DESIGN SYSTEM & AUDIT

## 1. Design System Overview

ImarahAI implements a professional, civic-focused UI built with React and Tailwind CSS. The interface is optimized to demonstrate the core capabilities of the system (Citizen Reporting, AI/YOLO Verification, Government Smart Routing) in an academic setting.

- **Theme**: Light Mode (Government/Civic focus).
- **Core Colors**:
  - `primary`: `#2563eb` (Blue - Trust, Action, Government)
  - `danger`: `#ef4444` (Red - Critical Alerts, Destructive Actions)
  - `warning`: `#f59e0b` (Yellow/Orange - Needs Verification, Medium Risk)
  - `success`: `#10b981` (Green - Verified, Completed, Low Risk)
  - `surface`: `#ffffff` (Clean backgrounds)
  - `surface-muted`: `#f8fafc` (Subtle visual separation)

## 2. Component System

The frontend relies on standard, reusable components located in `frontend/src/components/ui`:
- **Button**: Handles `primary`, `ghost`, `outline`, and `destructive` states. Includes built-in `isLoading` spinners.
- **Card**: Used universally to frame sections, stats, and reports.
- **Badge**: Dynamic coloring based on infrastructure status and risk levels.
- **Alert**: Displays errors, info, and success messages without modal interruptions.
- **Table**: Clean, dense, readable lists for the government dashboard.

## 3. User Experience (UX) Flows

### 3.1. Citizen UX (Report Creation)
The citizen reporting flow is simple, progressive, and mobile-first:
1. **Category Selection**: Visual icons (`DRAINAGE`, `ROAD`, etc.).
2. **Subcategory Selection**: Automatically filtered.
3. **Description**: Clear input for context.
4. **Evidence Upload**: Drag-and-drop or file picker with client-side previews. Max 3 files (JPG, PNG).
5. **Location Pinning**: Interactive map using Leaflet. Users can click to drop a precise pin.
6. **Review & Submit**: Summary card before finalizing the transaction.

*Final Polish Changes:* Reordered steps based on logical user flow (Category -> Description -> Evidence -> Location) to ensure evidence is captured before pinning location.

### 3.2. Citizen UX (Tracking)
Citizens use a clean search interface (`/tracking`) that displays:
- A clear timeline (Laporan Diterima -> Sedang Diverifikasi -> Sedang Ditangani -> Selesai).
- Safe data: Hides internal AI confidence, risk scores, and assignment notes.

### 3.3. Government UX (Dashboard)
A dense, operational dashboard (`/dashboard`):
- **Summary Cards**: Quick metrics (Total Reports, Unique Incidents, Critical/High Risk).
- **Smart Queue**: Filterable data table (by Status and Risk Level) presenting YOLO/AI prioritized tasks.
- **Visual Hierarchy**: Incidents marked `P1` (Critical) are highlighted automatically.

### 3.4. Government UX (Detail/Verification)
The report detail page (`/dashboard/report/:id`):
- **Status Badges**: Instantly visible.
- **AI Recommendations**: Segmented cleanly away from human decisions. It is clear that AI acts as an assistant (Temuan AI, Confidence).
- **Verification Tools**: Provides forms to change status, assign officers, and add internal notes.

*Final Polish Changes:* Removed mock/fake fallback data on API failure. Replaced with proper error states and Toasts to ensure demo honesty.

## 4. Accessibility & Responsiveness

- **Language**: Standard, approachable Bahasa Indonesia ("Terjadi eror" instead of "Terjadi galat").
- **Contrast**: Text uses `text-primary` (`#0f172a`) on white/light-gray backgrounds.
- **Responsiveness**: Responsive grid (`grid-cols-1 md:grid-cols-2 lg:grid-cols-5`) ensures the government dashboard scales down to mobile tablets safely. Leaflet maps use dynamic sizing (`100%` width).
- **Error States**: Replaced raw technical errors with human-readable Toasts and Alerts. Blank tables display empty-state text ("Tidak ada laporan yang cocok").

## 5. Final Audit Summary

The ImarahAI frontend architecture successfully meets the requirements of a high-quality academic project demo. It strictly avoids "gaming" aesthetics and neon distractions, presenting a trustworthy, data-driven interface suitable for simulated civic operations.

**STATUS: READY FOR ACADEMIC DEMO & UAT**
