# Planner alerts

A small Cloudflare Worker that sends the Planner app's alerts when they are due.

The phone scrambles each alert with its own key before it leaves the phone, so this service holds only a time and text it can't read. It runs on Cloudflare's free plan and makes its own signing key the first time it runs.
