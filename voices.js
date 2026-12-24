/* مكتبة الأصوات. target = طبقة مستهدفة بالهرتز تُحسب نسبةً إلى طبقة صوت المستخدم الفعلية،
   pitch و formant بنصف درجة موسيقية. أضف صوتًا جديدًا بإضافة سطر. */
window.MISHKAT_VOICES = [
  { id: 'orig', name: 'صوتي الأصلي', note: 'بلا أي تغيير', group: 'طبيعي', p: {} },
  { id: 'narrator', name: 'راوٍ دافئ', note: 'صوتك بعمق ووضوح إذاعي', group: 'طبيعي', p: { pitch: -1.5, formant: -1, bass: 4, treble: 2, warm: 1 } },
  { id: 'clear', name: 'مذيع واضح', note: 'صوتك أكثر حضورًا وثباتًا', group: 'طبيعي', p: { bass: -1, treble: 5, warm: 1 } },
  { id: 'man', name: 'رجل', note: 'طبقة رجالية متوسطة', group: 'شخصيات', p: { target: 118 } },
  { id: 'deep', name: 'رجل جهوري', note: 'عميق وممتلئ', group: 'شخصيات', p: { target: 88, bass: 4, warm: 1 } },
  { id: 'woman', name: 'امرأة', note: 'طبقة نسائية متوسطة', group: 'شخصيات', p: { target: 210 } },
  { id: 'girl', name: 'فتاة', note: 'أرق وأعلى', group: 'شخصيات', p: { target: 255, treble: 1 } },
  { id: 'child', name: 'طفل', note: 'صغير ومرح', group: 'شخصيات', p: { target: 310, bass: -4 } },
  { id: 'elder', name: 'شيخ مسن', note: 'رعشة خفيفة وإيقاع أهدأ', group: 'شخصيات', p: { target: 128, formant: -0.5, tremor: 0.55, speed: 0.9, bass: -3 } },
  { id: 'giant', name: 'عملاق', note: 'ضخم وبطيء', group: 'خيال', p: { pitch: -8, formant: -5, speed: 0.88, bass: 5, reverb: 0.2 } },
  { id: 'toon', name: 'شخصية كرتونية', note: 'رفيع وسريع', group: 'خيال', p: { pitch: 9, formant: 6, speed: 1.1 } },
  { id: 'robot', name: 'آلي', note: 'نبرة واحدة معدنية', group: 'خيال', p: { mono: 105 } },
  { id: 'whisper', name: 'همس', note: 'بلا نبرة، للأسرار', group: 'خيال', p: { whisper: 1 } },
  { id: 'hall', name: 'قاعة كبيرة', note: 'صدى واسع', group: 'أماكن', p: { reverb: 0.55 } },
  { id: 'far', name: 'من بعيد', note: 'مكتوم مع صدى', group: 'أماكن', p: { fx: 'far', reverb: 0.7 } },
  { id: 'radio', name: 'مذياع قديم', note: 'خشخشة خفيفة', group: 'أماكن', p: { fx: 'radio' } },
  { id: 'phone', name: 'عبر الهاتف', note: 'نطاق ضيق', group: 'أماكن', p: { fx: 'phone' } }
];
