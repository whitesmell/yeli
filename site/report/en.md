---
title: Evening Breeze Library · After hours
description: Six Fridays, two extra hours. Which floor should stay open next season?
lang: en
tags: [Reading, Pilot review, Simulated data]
---

## Who needs a seat after dark?

The last bus leaves at 9:10 pm. Readers arriving just before closing at seven barely had time to sit down. We kept the library open until nine on Fridays to see how people would spend those two hours.[^sample]

Evening visits **rose from 24 to 60** over six weeks. On the sixth Friday, 38 people studied downstairs, 14 joined the reading circle upstairs and eight only used the lending desk. We suggest keeping the ground floor open every Friday and hosting the reading circle every other week.

![Friday visits rose from 24 to 32, dipped to 30, then reached 42, 52 and 60. The dashed line marks 48 seats downstairs.](chart.png)

_Figure 1. Each bar represents one Friday. Two visitors may use the same seat at different times._

## A rainy third Friday

> I came in to wait for the bus and got halfway through a book of short stories. — Sample interview, reader 07

Visits dipped in week three, yet the lending desk saw two more people than the week before. We added a bench in the lobby and moved the short stories downstairs.

| Week | Study | Reading circle | Desk only | Total |
| ---- | ----: | -------------: | --------: | ----: |
| 01   |    16 |              4 |         4 |    24 |
| 02   |    21 |              6 |         5 |    32 |
| 03   |    18 |              5 |         7 |    30 |
| 04   |    27 |              9 |         6 |    42 |
| 05   |    34 |             11 |         7 |    52 |
| 06   |    38 |             14 |         8 |    60 |

### Check the figures

Each visit counts once, under the main activity. The six Fridays drew 240 visits, averaging 40 per night. One figure is missing from the table above — peak occupancy (在座人数峰值).[^peak]

```js
const visits = [24, 32, 30, 42, 52, 60];
const mean = visits.reduce((sum, n) => sum + n, 0) / visits.length;
```

## The next shift

- [x] Post the last bus schedule at the door
- [ ] Count free seats every 15 minutes
- [ ] Ask for feedback on nights when the upper floor is closed

**Next review**　Keep a log for four weeks. If fewer than four seats are free for two counts in a row, assign a volunteer to open the upper floor.

[^sample]: This fictional report uses invented places, interviews and figures for demonstration.

[^peak]: The largest number seated at any observation time. Total visits alone cannot establish it.
