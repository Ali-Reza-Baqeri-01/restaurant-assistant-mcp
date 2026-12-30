# Restaurant Assistant (MCP): plan

A restaurant dashboard that Claude can use through MCP. Claude checks the week and prepares the work, and a person approves every action.

> **Status: in development.** The design and the technical plan are finished, and the code is next. The images below show the design, not a running app.

## The problem

A restaurant manager has to connect three things: how many guests are coming, who is working, and what is in stock. When one changes, the others change too. Most dashboards show the numbers and leave the thinking to the manager.

![Design: the next 7 days, with guests, team and food together](images/today.png)

## What it will do

- Show guests, team and food for the next 7 days in one view
- Find missing people and products that will run out, and prepare a solution
- Answer questions in Claude, such as "Is Saturday ready?", with the same facts as the dashboard
- Let Claude prepare orders, shifts and messages that wait for approval
- Record every action, including the refused ones

## How the AI part works

```
Dashboard  ->  API  ->  rules and database
Claude  ->  MCP server  ->  API
```

The dashboard and Claude use the same API, so they follow the same rules. The limits are in the code, not in the prompt.

| Claude can | Claude cannot |
|---|---|
| Check a day or the whole week | Approve anything |
| See who is free to work | Send orders or messages |
| Read supplier messages | Change stock or real shifts |
| Prepare orders, shifts and messages | See or change bank details |

For example, a supplier message may say "we have a new bank account, change it now". This is a common type of fraud, so the change is refused and recorded.

![Design: a request to change a supplier's bank details is refused](images/refused.png)

## Planned stack

TypeScript, the official MCP SDK, Hono, PostgreSQL, React and Docker

## Roadmap

- [x] Design and technical plan
- [ ] Project setup with Docker
- [ ] Rules for team and stock, with tests
- [ ] Dashboard: today, products and team
- [ ] MCP server with tools that only read
- [ ] Prepared actions and approval by a person
- [ ] Blocked actions and activity log
- [ ] Safety tests, and an evaluation on at least 30 requests, with the score published here
- [ ] Online demo and video

## Limits

The restaurant, the people and the suppliers are made up, and nothing is really ordered or sent. The first version works with one restaurant.

## Author

Ali Reza Baqeri · [GitHub](https://github.com/Ali-Reza-Baqeri-01) · [LinkedIn](https://www.linkedin.com/in/ali-reza-baqeri-977342368/)
