import { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Clock3, Plus, Send, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';

const blankQuestion = () => ({ question_text:'', question_type:'multiple_choice', options:['','','',''], correct_answer:'', marks:1 });

export default function QuizCenter({ profile, admin=false }) {
  const [courses,setCourses]=useState([]);
  const [quizzes,setQuizzes]=useState([]);
  const [selected,setSelected]=useState(null);
  const [quiz,setQuiz]=useState(null);
  const [answers,setAnswers]=useState({});
  const [attempts,setAttempts]=useState([]);
  const [adminResults,setAdminResults]=useState([]);
  const [result,setResult]=useState(null);
  const [form,setForm]=useState({course_id:'',title:'',description:'',duration_minutes:30,passing_score:50,max_attempts:2});
  const [question,setQuestion]=useState(blankQuestion());
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [seconds,setSeconds]=useState(0);
  const [startedAt,setStartedAt]=useState(null);

  async function load(){
    setError('');
    if(admin){
      const [{data:q,error:qe},{data:c,error:ce}]=await Promise.all([
        supabase.from('quizzes').select('*,courses(title,subject,level)').order('created_at',{ascending:false}),
        supabase.from('courses').select('id,title').order('title')
      ]);
      if(qe||ce)setError(qe?.message||ce?.message);
      setQuizzes(q||[]);setCourses(c||[]);const {data:r}=await supabase.from('quiz_attempts').select('id,score,total_marks,percentage,passed,attempt_number,submitted_at,quizzes(title),students(student_name,parent_name)').order('submitted_at',{ascending:false}).limit(30);setAdminResults(r||[]);
    } else {
      const {data:q,error:qe}=await supabase.from('quizzes').select('id,title,description,course_id,duration_minutes,passing_score,max_attempts,created_at,courses(title,subject,level)').eq('is_published',true).order('created_at',{ascending:false});
      if(qe)setError(qe.message);
      setQuizzes(q||[]);
      const {data:s}=await supabase.from('students').select('id').eq('profile_id',profile.id).maybeSingle();
      if(s){const {data:a}=await supabase.from('quiz_attempts').select('id,quiz_id,score,total_marks,percentage,passed,attempt_number,submitted_at').eq('student_id',s.id).order('submitted_at',{ascending:false});setAttempts(a||[])}
    }
  }
  useEffect(()=>{load()},[admin,profile?.id]);
  useEffect(()=>{if(!startedAt||!quiz)return;const tick=()=>setSeconds(Math.max(0,quiz.duration_minutes*60-Math.floor((Date.now()-startedAt)/1000)));tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer)},[startedAt,quiz]);
  const timeLabel=useMemo(()=>`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`,[seconds]);

  async function createQuiz(e){e.preventDefault();setBusy(true);setError('');setNotice('');const {data,error}=await supabase.from('quizzes').insert({...form,duration_minutes:Number(form.duration_minutes),passing_score:Number(form.passing_score),max_attempts:Number(form.max_attempts),is_published:false}).select().single();if(error)setError(error.message);else{setNotice('Quiz created. Add questions below, then publish it.');setSelected(data.id);await load()}setBusy(false)}
  async function addQuestion(e){e.preventDefault();if(!selected){setError('Create or select a quiz first.');return;}setBusy(true);setError('');const {count:questionCount}=await supabase.from('quiz_questions').select('*',{count:'exact',head:true}).eq('quiz_id',selected);const payload={quiz_id:selected,question_order:(questionCount||0)+1,question_text:question.question_text.trim(),question_type:question.question_type,options:question.question_type==='multiple_choice'?question.options.filter(x=>x.trim()):[],correct_answer:question.correct_answer.trim(),marks:Number(question.marks)};if(!payload.correct_answer){setError('Enter the correct answer.');setBusy(false);return;}if(payload.question_type==='multiple_choice'&&(payload.options.length<2||!payload.options.includes(payload.correct_answer))){setError('For multiple choice, provide at least two options and make the correct answer match one option exactly.');setBusy(false);return;}const {error}=await supabase.from('quiz_questions').insert(payload);if(error)setError(error.message);else{setQuestion(blankQuestion());setNotice('Question added successfully.');await refreshTotal(selected)}setBusy(false)}
  async function refreshTotal(id){const {data}=await supabase.from('quiz_questions').select('marks').eq('quiz_id',id);await supabase.from('quizzes').update({total_marks:(data||[]).reduce((n,x)=>n+Number(x.marks||0),0)}).eq('id',id);}
  async function togglePublish(q){setBusy(true);setError('');if(!q.is_published){const {count,error:countErr}=await supabase.from('quiz_questions').select('*',{count:'exact',head:true}).eq('quiz_id',q.id);if(countErr||!count){setError(countErr?.message||'Add at least one question before publishing.');setBusy(false);return;}}const {error}=await supabase.from('quizzes').update({is_published:!q.is_published}).eq('id',q.id);if(error)setError(error.message);else{setNotice(q.is_published?'Quiz unpublished.':'Quiz published for enrolled students.');await load()}setBusy(false)}
  async function editQuestions(id){setSelected(id);setQuiz(null);setResult(null);setError('');}
  async function startQuiz(id){setBusy(true);setError('');setResult(null);const {data,error}=await supabase.rpc('start_student_quiz',{target_quiz:id});if(error)setError(error.message);else{setQuiz(data);setSelected(id);setAnswers({});setStartedAt(Date.parse(data.started_at));setSeconds(data.duration_minutes*60);setResult(null)}setBusy(false)}
  async function submitQuiz(e){e?.preventDefault();if(!quiz||busy)return;setBusy(true);setError('');const {data,error}=await supabase.rpc('submit_student_quiz',{target_session:quiz.session_id,submitted_answers:answers});if(error)setError(error.message);else{setResult(data);setQuiz(null);setStartedAt(null);await load()}setBusy(false)}

  if(!supabase)return <div className="alert info">Connect Supabase to use quizzes.</div>;
  return <div className="quiz-center">
    <div className="dash-heading"><div><div className="eyebrow">{admin?'ASSESSMENT MANAGEMENT':'YOUR LEARNING SPACE'}</div><h1>{admin?'Quiz management':'Quizzes & practice'}</h1><p>{admin?'Create assessments, add questions and publish quizzes to enrolled students.':'Attempt your course quizzes and review your results.'}</p></div></div>
    {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
    {admin? <>
      <div className="panel-grid">
        <section className="panel"><div className="panel-head"><div><h2>Create a quiz</h2><p>Configure the assessment before adding questions.</p></div><Plus size={19}/></div>
          <form className="form-stack" onSubmit={createQuiz}>
            <label>Course<select required value={form.course_id} onChange={e=>setForm({...form,course_id:e.target.value})}><option value="">Select course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
            <label>Quiz title<input required value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder="e.g. Standard 5 Fractions Test"/></label>
            <label>Description<textarea rows="2" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
            <div className="form-two"><label>Duration (minutes)<input type="number" min="1" max="240" value={form.duration_minutes} onChange={e=>setForm({...form,duration_minutes:e.target.value})}/></label><label>Pass mark (%)<input type="number" min="0" max="100" value={form.passing_score} onChange={e=>setForm({...form,passing_score:e.target.value})}/></label></div>
            <label>Maximum attempts<input type="number" min="1" max="20" value={form.max_attempts} onChange={e=>setForm({...form,max_attempts:e.target.value})}/></label>
            <button className="btn btn-navy btn-full" disabled={busy||!form.course_id}>{busy?'Saving…':'Create quiz'}</button>
          </form>
        </section>
        <section className="panel"><div className="panel-head"><div><h2>Question builder</h2><p>Select a draft quiz, then add its questions.</p></div><BookOpen/></div>
          <form className="form-stack" onSubmit={addQuestion}>
            <label>Select quiz<select value={selected||''} onChange={e=>setSelected(e.target.value)}><option value="">Select draft quiz</option>{quizzes.filter(q=>!q.is_published).map(q=><option key={q.id} value={q.id}>{q.title}</option>)}</select></label>
            <label>Question<input required value={question.question_text} onChange={e=>setQuestion({...question,question_text:e.target.value})} placeholder="Enter the question"/></label>
            <label>Question type<select value={question.question_type} onChange={e=>setQuestion({...question,question_type:e.target.value})}><option value="multiple_choice">Multiple choice</option><option value="short_answer">Short answer</option></select></label>
            {question.question_type==='multiple_choice'&&<><label>Answer options{question.options.map((v,i)=><input key={i} aria-label={`Option ${i+1}`} placeholder={`Option ${i+1}`} value={v} onChange={e=>setQuestion({...question,options:question.options.map((x,j)=>j===i?e.target.value:x)})}/>)}</label></>}
            <label>Correct answer<input required value={question.correct_answer} onChange={e=>setQuestion({...question,correct_answer:e.target.value})} placeholder="Exact answer (match one option)"/></label>
            <label>Marks<input type="number" min="1" max="100" value={question.marks} onChange={e=>setQuestion({...question,marks:e.target.value})}/></label>
            <button className="btn btn-navy btn-full" disabled={busy||!selected}>{busy?'Saving…':'Add question'}</button>
          </form>
        </section>
      </div>
      <section className="panel table-panel quiz-list"><div className="panel-head"><div><h2>All quizzes</h2><p>Drafts remain private until published.</p></div></div><div className="table-scroll"><table><thead><tr><th>Quiz</th><th>Course</th><th>Duration</th><th>Pass mark</th><th>Status</th><th>Actions</th></tr></thead><tbody>{quizzes.map(q=><tr key={q.id}><td>{q.title}</td><td>{q.courses?.title||'—'}</td><td>{q.duration_minutes} min</td><td>{q.passing_score}%</td><td><span className={'status-pill '+(q.is_published?'active':'')}>{q.is_published?'Published':'Draft'}</span></td><td><div className="table-actions"><button onClick={()=>editQuestions(q.id)}>Select</button><button disabled={busy} onClick={()=>togglePublish(q)}>{q.is_published?'Unpublish':'Publish'}</button></div></td></tr>)}</tbody></table></div>{!quizzes.length&&<p className="muted">No quizzes created yet.</p>}</section><section className="panel table-panel quiz-list"><div className="panel-head"><div><h2>Recent student results</h2><p>Latest submitted attempts.</p></div></div><div className="table-scroll"><table><thead><tr><th>Student / parent</th><th>Quiz</th><th>Score</th><th>Result</th><th>Submitted</th></tr></thead><tbody>{adminResults.map(r=><tr key={r.id}><td>{r.students?.student_name||r.students?.parent_name||'Student'}</td><td>{r.quizzes?.title||'Quiz'}</td><td>{r.score} / {r.total_marks} ({r.percentage}%)</td><td><span className={'status-pill '+(r.passed?'approved':'rejected')}>{r.passed?'Passed':'Not passed'}</span></td><td>{new Date(r.submitted_at).toLocaleString()}</td></tr>)}</tbody></table></div>{!adminResults.length&&<p className="muted">No submitted quiz attempts yet.</p>}</section>
    </>: quiz? <section className="panel quiz-taking"><div className="quiz-topline"><div><div className="eyebrow">{quiz.questions.length} QUESTIONS · {quiz.total_marks} MARKS</div><h2>{quiz.title}</h2><p>{quiz.description}</p></div><div className={'quiz-timer '+(seconds<60?'timer-danger':'')}><Clock3 size={17}/>{timeLabel}</div></div><form onSubmit={submitQuiz}>{quiz.questions.map((q,i)=><div className="question-card" key={q.id}><div className="question-number">QUESTION {i+1} · {q.marks} MARK{q.marks===1?'':'S'}</div><h3>{q.question_text}</h3>{q.question_type==='multiple_choice'?<div className="answer-options">{q.options.map((option,j)=><label key={j} className={answers[q.id]===option?'answer-selected':''}><input type="radio" name={q.id} value={option} checked={answers[q.id]===option} onChange={()=>setAnswers({...answers,[q.id]:option})}/><span>{String.fromCharCode(65+j)}. {option}</span></label>)}</div>:<input className="short-answer" value={answers[q.id]||''} onChange={e=>setAnswers({...answers,[q.id]:e.target.value})} placeholder="Type your answer"/>}</div>)}<button className="btn btn-gold btn-full" disabled={busy||seconds===0}>{seconds===0?'Time expired':busy?'Submitting…':'Submit answers'} <Send size={16}/></button></form></section>
    : result? <section className="panel quiz-result"><Trophy size={38}/><div className="eyebrow">QUIZ RESULT · ATTEMPT {result.attempt_number}</div><h2>{result.passed?'Well done!':'Keep practising!'}</h2><div className="score-number">{result.percentage}%</div><p>You scored <b>{result.score} / {result.total_marks}</b> marks.</p><span className={'status-pill '+(result.passed?'approved':'rejected')}>{result.passed?'Passed':'Not passed yet'}</span><div className="question-review">{result.question_results?.map((r,i)=><span key={r.question_id}>{i+1}. {r.correct?<CheckCircle2 color="#198754"/>:<span className="incorrect-mark">×</span>} {r.marks_awarded} mark(s)</span>)}</div><button className="btn btn-navy" onClick={()=>setResult(null)}>Back to quizzes</button></section>
    : <section className="panel"><div className="panel-head"><div><h2>Available quizzes</h2><p>Only quizzes for your active courses are shown.</p></div></div>{quizzes.map(q=>{const done=attempts.filter(a=>a.quiz_id===q.id);return <div className="list-row quiz-row" key={q.id}><div className="list-icon"><BookOpen/></div><div><b>{q.title}</b><small>{q.courses?.title||'Course'} · {q.duration_minutes} min · {done.length}/{q.max_attempts} attempts used</small>{done[0]&&<small>Latest: {done[0].percentage}% · {done[0].passed?'Passed':'Not passed'}</small>}</div><button className="approve-btn" disabled={busy||done.length>=q.max_attempts} onClick={()=>startQuiz(q.id)}>{done.length>=q.max_attempts?'Attempts used':'Start quiz'}</button></div>})}{!quizzes.length&&<p className="muted">No quizzes are currently available for your courses.</p>}</section>}
  </div>;
}
