import { Award, Check, LockKeyhole, Rocket, Target, Zap } from "lucide-react";

type ProgressAssignment = { score: number | null; question_count: number; submitted_at: string | null };

const LEVEL_XP = 50;

export function earnedQuizXP(score: number) {
  return 10 + 5 * score;
}

export function StudentProgress({ assignments }: { assignments: ProgressAssignment[] }) {
  const completed = assignments.filter((item) => item.submitted_at !== null && item.score !== null);
  const xp = completed.reduce((total, item) => total + earnedQuizXP(item.score ?? 0), 0);
  const levelProgress = xp % LEVEL_XP;
  const level = Math.floor(xp / LEVEL_XP) + 1;
  const badges = [
    { name: "First steps", goal: "Submit your first quiz", earned: completed.length >= 1, Icon: Rocket },
    {
      name: "Perfect score", goal: "Get every answer right in a quiz",
      earned: completed.some((item) => item.question_count > 0 && item.score === item.question_count), Icon: Target,
    },
    {
      name: "Steady learner", goal: `Complete three quizzes (${Math.min(completed.length, 3)}/3)`,
      earned: completed.length >= 3, Icon: Award,
    },
  ];
  const earned = badges.filter((badge) => badge.earned).length;

  return <section className="student-progress" aria-labelledby="student-progress-title">
    <div className="progress-overview">
      <div className="progress-overview-title">
        <span className="progress-xp-icon"><Zap size={21} aria-hidden /></span>
        <div><h2 id="student-progress-title">Your learning progress</h2><p>Level {level}</p></div>
        <strong className="progress-xp-total">{xp} XP</strong>
      </div>
      <label className="progress-meter-label" htmlFor="learning-level-progress">
        <span>Progress to level {level + 1}</span><span>{levelProgress} / {LEVEL_XP} XP</span>
      </label>
      <progress id="learning-level-progress" value={levelProgress} max={LEVEL_XP} />
      <p className="progress-rule">10 XP per submitted quiz, plus 5 XP per correct answer.</p>
    </div>
    <div className="panel progress-badges">
      <div className="progress-badges-heading"><h3>Achievements</h3><span>{earned} of {badges.length} earned</span></div>
      <ul>
        {badges.map(({ name, goal, earned: unlocked, Icon }) => <li key={name} data-earned={unlocked}>
          <span className="progress-badge-icon"><Icon size={18} aria-hidden /></span>
          <div><strong>{name}</strong><p>{goal}</p></div>
          <span className="progress-badge-status"><span className="sr-only">{unlocked ? "Earned" : "Locked"}</span>
            {unlocked ? <Check size={16} aria-hidden /> : <LockKeyhole size={15} aria-hidden />}
          </span>
        </li>)}
      </ul>
    </div>
  </section>;
}
