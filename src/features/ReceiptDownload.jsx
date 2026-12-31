import { useState } from 'react';
import { Download } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { supabase } from '../lib/supabase';

export default function ReceiptDownload({ receiptId, compact=false }) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function download(){
    if(!receiptId)return;
    setBusy(true);setError('');
    try {
      const {data,error}=await supabase.from('receipts').select('id,receipt_number,issued_at,payments(amount,payment_type,payment_reference,created_at,students(student_name,parent_name,parent_phone,profiles(full_name,email)),courses(title,subject,level))').eq('id',receiptId).single();
      if(error)throw error;
      const payment=data.payments||{};const student=payment.students||{};const parent=student.profiles||{};const course=payment.courses||{};
      const doc=new jsPDF({unit:'mm',format:'a5',orientation:'landscape'});
      try { const logoImage = new Image(); logoImage.src = '/logo.webp'; await new Promise((resolve,reject)=>{logoImage.onload=resolve;logoImage.onerror=reject}); const canvas=document.createElement('canvas'); canvas.width=logoImage.naturalWidth; canvas.height=logoImage.naturalHeight; canvas.getContext('2d').drawImage(logoImage,0,0); doc.addImage(canvas.toDataURL('image/png'),'PNG',14,5,42,27); } catch { /* Text branding remains if the logo cannot be loaded. */ }
      doc.setFillColor(10,29,57);doc.rect(0,0,210,39,'F');
      doc.setTextColor(255,255,255);doc.setFont('helvetica','bold');doc.setFontSize(19);doc.text('SUCCESS KIDS CENTRE',60,17);
      doc.setFont('helvetica','normal');doc.setFontSize(9);doc.text('LEARN  ·  IMPROVE  ·  SUCCEED',60,25);
      doc.setTextColor(196,154,55);doc.setFont('helvetica','bold');doc.setFontSize(15);doc.text('OFFICIAL PAYMENT RECEIPT',196,18,{align:'right'});
      doc.setTextColor(30,43,62);doc.setFont('helvetica','bold');doc.setFontSize(10);doc.text('Receipt details',14,52);
      doc.setFont('helvetica','normal');doc.setFontSize(9);
      const lines=[
        ['Receipt number',data.receipt_number],['Date issued',new Date(data.issued_at).toLocaleString('en-MY')],
        ['Student name',student.student_name||parent.full_name||'—'],['Parent / guardian',student.parent_name||'—'],
        ['Email',parent.email||'—'],['Course',course.title||'—'],['Subject / level',[course.subject,course.level].filter(Boolean).join(' · ')||'—'],
        ['Payment type',payment.payment_type==='monthly'?'Monthly subscription':'Individual course'],
        ['Transaction reference',payment.payment_reference||'—'],['Payment date',payment.created_at?new Date(payment.created_at).toLocaleDateString('en-MY'):'—']
      ];
      let y=61;for(const [label,value] of lines){doc.setTextColor(105,116,132);doc.text(label,14,y);doc.setTextColor(30,43,62);doc.text(String(value),68,y);y+=7;}
      doc.setFillColor(247,242,228);doc.roundedRect(142,55,54,28,3,3,'F');doc.setTextColor(130,96,27);doc.setFont('helvetica','bold');doc.setFontSize(9);doc.text('AMOUNT PAID',149,64);doc.setFontSize(18);doc.text(`RM ${Number(payment.amount||0).toFixed(2)}`,149,75);
      doc.setTextColor(110,120,135);doc.setFont('helvetica','italic');doc.setFontSize(8);doc.text('This receipt confirms that the payment was reviewed and approved by Success Kids Centre.',14,135);
      doc.setDrawColor(220,224,230);doc.line(14,136,196,136);doc.setFont('helvetica','normal');doc.text('Thank you for learning with Success Kids Centre.',14,142);
      doc.save(`${data.receipt_number}.pdf`);
    } catch(e){setError(e.message||'Unable to generate receipt.');}
    setBusy(false);
  }
  return <span className="receipt-download"><button type="button" className={compact?'receipt-btn compact':'receipt-btn'} onClick={download} disabled={busy}><Download size={14}/>{busy?'Preparing…':'PDF receipt'}</button>{error&&<small className="receipt-error">{error}</small>}</span>;
}
