# Five ideas for running your agents

Clickable mocks of ways to work with two agents (Pally and Instinct) that keep their to-dos in GitHub issues.
Open `index.html` in a browser; there is nothing to install. All names, companies and tasks are made up.

| Mock | Idea | What it would write to GitHub |
|---|---|---|
| [Three questions a day](three-questions.html) | Agents get three questions a day. Each shows what they checked and what happens if you stay quiet. Your answer is posted to the issue. | A comment on the issue |
| [One room](one-room.html) | You and both agents share one conversation. Any message can become an issue, and any issue shows the messages behind it. | Issues, owner labels and comments |
| [Your turn](your-turn.html) | Only the steps an agent cannot do, such as a site check or a signature. Finish one and the work carries on. | A comment when a step is handed back |
| [Receipts](receipts.html) | What agents say they did, next to the proof. An issue without proof stays open. | Proof on the issue, then closes it |
| [Standing orders](standing-orders.html) | Repeated answers become a rule. Test it on past decisions, then add it to AGENTS.md as a pull request. | A pull request to `AGENTS.md` |

## Research behind them

- [Oversight Has a Capacity](https://arxiv.org/abs/2606.08919): in a model of a reviewer who tires, asking for more approvals can make a system less safe. Behind *Three questions a day*.
- [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657): groups failures into system design, agents falling out of step, and checking finished work. Behind *One room* and *Receipts*.
- [Cloudflare Human in the Loop](https://developers.cloudflare.com/browser-run/features/human-in-the-loop/): a browser session that pauses for a person, then resumes. Behind *Your turn*.
- [AI Agents Push Humans Out of the Loop](https://arxiv.org/abs/2608.23642): argues that oversight tools should support human judgement. Behind *Standing orders*.
- [Magentic-UI](https://arxiv.org/abs/2507.22358): tested ways for people to plan with, guard and step in for agents.
