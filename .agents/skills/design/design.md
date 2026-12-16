# AI Drainage Agent — Design System

## Product

AI-powered urban drainage monitoring, diagnosis, prioritization, and routing platform.

The system connects citizen reports, authorized CCTV, environmental data, historical data, AI analysis, maps, and government response workflows.

---

# Design Direction

The application must feel:

* Government / Civic
* Professional
* Trustworthy
* Data-focused
* Map-first
* Accessible
* Mobile-friendly for citizens
* Dense and information-rich for government users

The design should look like a modern civic technology platform, not a generic AI SaaS dashboard.

---

# Design Principles

Prioritize:

1. Usability
2. Accessibility
3. Information clarity
4. Trust
5. Data visibility
6. Responsive design
7. Visual consistency
8. Aesthetic refinement

Avoid visual decoration that does not provide functional value.

---

# Citizen Portal

The citizen portal is primarily mobile-first.

Citizens do not need to create an account to submit a report.

Prioritize:

* Report drainage problems
* GPS location
* Manual map pin
* Photo/video evidence
* Problem classification
* Report tracking
* Public information

Use simple language and clear actions.

Forms should be short and use conditional questions where possible.

---

# Government Dashboard

The government dashboard is primarily desktop-oriented.

Prioritize:

* Map
* Reports
* AI analysis
* Risk
* Priority
* CCTV
* Smart routing
* Assignments
* Status tracking
* Historical analytics

Use a dense but organized layout.

Avoid excessive empty space.

---

# Map-First

The map is one of the primary interfaces.

Display:

* Citizen reports
* Drainage infrastructure
* CCTV
* Flood/genangan
* Risk
* Priority
* Administrative boundaries
* Responsible authorities
* Field assignments

Users should be able to:

* Zoom
* Pan
* Filter
* Select markers
* View details
* Toggle map layers

---

# AI Analysis

AI results are decision-support information.

Display:

* Detection
* Estimated cause
* Confidence
* Risk
* Priority recommendation
* Recommended action
* Data sources
* Verification status

Never present AI results as absolute truth.

Example:

AI Diagnosis
Estimated cause: Drain blockage

Confidence: 87%

Recommended Priority: High

Verification: Awaiting field verification

---

# Accessibility

The interface must be accessible.

Requirements:

* Good contrast
* Readable typography
* Clear buttons
* Visible focus states
* Keyboard accessibility where applicable
* Large touch targets
* Do not rely only on color
* Use text and icons together for important statuses

Example:

Do not use only:

🔴

Instead use:

🔴 HIGH RISK

---

# Responsive Design

## Mobile

Optimize for citizen activities:

* Reporting
* GPS
* Camera
* Photo/video upload
* Tracking reports
* Public map

## Desktop

Optimize for government activities:

* Monitoring
* Maps
* CCTV
* Reports
* AI analysis
* Priority
* Smart routing
* Analytics
* Tables

---

# Visual Style

Use:

* Clean typography
* Clear hierarchy
* Professional spacing
* Consistent components
* Subtle borders
* Functional cards
* Clear status indicators
* Data-oriented layouts

Avoid:

* Excessive gradients
* Excessive glassmorphism
* Excessive rounded cards
* Unnecessary animations
* Neon/futuristic AI effects
* Decorative charts
* Excessive icons
* Generic AI dashboard aesthetics

---

# Design References

Use Linear as a structural reference.

Use Stripe as a reference for:

* Forms
* Data presentation
* Tables
* Administrative interfaces

Use civic/government technology interfaces as inspiration for:

* Trust
* Accessibility
* Public-service usability

Use GIS interfaces as inspiration for the map.

Do not copy another company's branding, logo, or exact visual identity.

Create an original visual identity for the AI Drainage Agent.

---

# Component Consistency

Keep the following consistent across the entire application:

* Buttons
* Inputs
* Forms
* Cards
* Tables
* Badges
* Alerts
* Modals
* Navigation
* Sidebar
* Map controls
* Status indicators

Components should be reusable and predictable.

---

# Trust & Transparency

Show appropriate information such as:

* Report status
* Last update
* Responsible authority
* AI analysis timestamp
* Data source
* Verification status

Do not expose unnecessary personal information from citizens.

---

# Security UX

The interface must clearly communicate security-sensitive events.

Examples:

* Login
* MFA
* Permission denied
* Session expiration
* File validation
* Unauthorized CCTV access
* Suspicious activity

Never expose sensitive system information unnecessarily.

---

# Anti-Slop

The UI must not look like generic AI-generated software.

Avoid:

* Random gradients
* Excessive glass effects
* Excessive rounded containers
* Giant headings
* Too many cards
* Too many colors
* Decorative dashboards
* Fake AI futuristic effects
* Excessive animations
* Unnecessary empty space
* Repetitive components

Every major visual element must have a functional purpose.
