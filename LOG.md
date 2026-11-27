# LOG
date | slug | shipped/dropped | URL | what I learned
2026-11-20 | uv-catastrophe | shipped | https://hammerheadllama.github.io/masterpiece/uv-catastrophe/ | Bin-edge convention alone moved Gate 6 from −0.8% to −1.8%, and a quartic peak fit carries ~5e-4 bias; prototype the conventions before writing tolerances.
2026-11-27 | loschmidts-button | shipped | https://hammerheadllama.github.io/masterpiece/loschmidts-button/ | Math.cos/sin are implementation-approximated: a 1-ulp Node/Chromium difference in 19 of 512 initial velocities made the page and the gates run different gases. When chaos amplifies the last bit, build inputs from IEEE-exact ops only (rejection + √).
