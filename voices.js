/* مكتبة الأصوات. target = طبقة مستهدفة بالهرتز تُحسب نسبةً إلى طبقة صوت المستخدم الفعلية،
   pitch و formant بنصف درجة موسيقية. breath = نَفَس ناعم يخفف حدة
   الصوت (0 إلى 0.4). أضف صوتًا جديدًا بإضافة سطر. */
window.MISHKAT_VOICES = [
  { id: 'orig', name: 'صوتي الأصلي', note: 'بلا أي تغيير', group: 'طبيعي', p: {} },
  { id: 'narrator', name: 'راوٍ دافئ', note: 'صوتك بعمق ووضوح إذاعي', group: 'طبيعي', p: { pitch: -1.5, formant: -1, bass: 4, treble: 2, warm: 1 } },
  { id: 'clear', name: 'مذيع واضح', note: 'صوتك أكثر حضورًا وثباتًا', group: 'طبيعي', p: { bass: -1, treble: 5, warm: 1 } },
  { id: 'man', name: 'رجل', note: 'طبقة رجالية متوسطة', group: 'رجال', p: { target: 118 } },
  { id: 'mancalm', name: 'رجل هادئ', note: 'ناعم ومتمهّل', group: 'رجال', p: { target: 108, bass: 2, treble: -3, warm: 1, breath: 0.12, speed: 0.95 } },
  { id: 'mankind', name: 'رجل حنون', note: 'دافئ قريب، للقصص', group: 'رجال', p: { target: 98, formant: -0.6, bass: 3, treble: -4, warm: 1, breath: 0.18, speed: 0.93 } },
  { id: 'manlight', name: 'رجل رقيق', note: 'خفيف ولطيف', group: 'رجال', p: { target: 132, formant: 0.4, treble: -2, breath: 0.22 } },
  { id: 'youth', name: 'شاب', note: 'حيوي وواضح', group: 'رجال', p: { target: 145, formant: 0.9, treble: 2, speed: 1.04 } },
  { id: 'docu', name: 'معلّق وثائقي', note: 'رزين وواضح المخارج', group: 'رجال', p: { target: 92, formant: -1.2, bass: 3, treble: 3, warm: 1, speed: 0.94 } },
  { id: 'deep', name: 'رجل جهوري', note: 'عميق وممتلئ', group: 'رجال', p: { target: 84, bass: 4, warm: 1 } },
  { id: 'woman', name: 'امرأة', note: 'طبقة نسائية متوسطة', group: 'نساء', p: { target: 210 } },
  { id: 'womancalm', name: 'امرأة هادئة', note: 'ناعمة ومتمهّلة', group: 'نساء', p: { target: 196, treble: -3, warm: 1, breath: 0.12, speed: 0.95 } },
  { id: 'mother', name: 'أم حنونة', note: 'دافئة، لقصص الأطفال', group: 'نساء', p: { target: 184, formant: -0.4, bass: 2, treble: -2, warm: 1, breath: 0.16, speed: 0.94 } },
  { id: 'silk', name: 'صوت ناعم', note: 'رقيق وخافت الحدة', group: 'نساء', p: { target: 222, formant: 0.3, treble: -4, breath: 0.26 } },
  { id: 'anchor', name: 'مذيعة', note: 'واضحة وحاضرة', group: 'نساء', p: { target: 202, bass: -1, treble: 4, warm: 1 } },
  { id: 'lady', name: 'سيدة وقورة', note: 'أعمق وأرزن', group: 'نساء', p: { target: 168, formant: -0.8, bass: 2, warm: 1, speed: 0.93 } },
  { id: 'younglady', name: 'شابة', note: 'حيوية ومشرقة', group: 'نساء', p: { target: 236, formant: 0.6, treble: 2, speed: 1.04 } },
  { id: 'girl', name: 'فتاة', note: 'أرق وأعلى', group: 'نساء', p: { target: 262, treble: 1 } },
  { id: 'child', name: 'طفل', note: 'صغير ومرح', group: 'شخصيات', p: { target: 310, bass: -4 } },
  { id: 'elder', name: 'شيخ مسن', note: 'رعشة خفيفة وإيقاع أهدأ', group: 'شخصيات', p: { target: 128, formant: -0.5, tremor: 0.55, speed: 0.9, bass: -3 } },
  { id: 'granny', name: 'جدة', note: 'رعشة خفيفة وحكايات', group: 'شخصيات', p: { target: 178, formant: -0.3, tremor: 0.45, speed: 0.88, bass: -2, breath: 0.1 } },
  { id: 'giant', name: 'عملاق', note: 'ضخم وبطيء', group: 'خيال', p: { pitch: -8, formant: -5, speed: 0.88, bass: 5, reverb: 0.2 } },
  { id: 'toon', name: 'شخصية كرتونية', note: 'رفيع وسريع', group: 'خيال', p: { pitch: 9, formant: 6, speed: 1.1 } },
  { id: 'robot', name: 'آلي', note: 'نبرة واحدة معدنية', group: 'خيال', p: { mono: 105 } },
  { id: 'whisper', name: 'همس', note: 'بلا نبرة، للأسرار', group: 'خيال', p: { whisper: 1 } },
  { id: 'hall', name: 'قاعة كبيرة', note: 'صدى واسع', group: 'أماكن', p: { reverb: 0.55 } },
  { id: 'far', name: 'من بعيد', note: 'مكتوم مع صدى', group: 'أماكن', p: { fx: 'far', reverb: 0.7 } },
  { id: 'radio', name: 'مذياع قديم', note: 'خشخشة خفيفة', group: 'أماكن', p: { fx: 'radio' } },
  { id: 'phone', name: 'عبر الهاتف', note: 'نطاق ضيق', group: 'أماكن', p: { fx: 'phone' } }
];
