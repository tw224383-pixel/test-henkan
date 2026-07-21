/**
 * テスト成績一発変換くん（黒田作成） - 児童成績・評定管理システム
 * メインロジック
 */

// --- State Management ---
const state = {
    students: [],
    tests: [], // { id, subject, testName, perspective, maxScore, thresholdA, thresholdB } (thresholdA/B no longer used heavily but kept for legacy)
    settings: {
        globalA: 80,
        globalB: 50,
        evalType: 'ABC' // or '123'
    },
    overallThresholds: {} // { "国語_知・技": { a: 80, b: 50 } }
};

// --- DOM Elements ---
const els = {
    navItems: document.querySelectorAll('.nav-item'),
    sections: document.querySelectorAll('.view-section'),
    
    // Roster
    classSizeInput: document.getElementById('class-size'),
    generateExcelBtn: document.getElementById('generate-excel-btn'),
    downloadSampleBtn: document.getElementById('download-sample-btn'),
    
    // CSV Builder
    tplSubject: document.getElementById('tpl-subject'),
    tplTestName: document.getElementById('tpl-testname'),
    addTplColBtn: document.getElementById('add-tpl-col-btn'),
    tplColumnsList: document.getElementById('tpl-columns-list'),
    
    dropZone: document.getElementById('drop-zone'),
    fileUpload: document.getElementById('file-upload'),
    dataPreviewContainer: document.getElementById('data-preview-container'),
    dataPreviewTable: document.getElementById('data-preview-table'),
    clearDataBtn: document.getElementById('clear-data-btn'),
    
    // Tests
    testScoresTable: document.getElementById('test-scores-table'),
    subjectFilter: document.getElementById('subject-filter'),
    testFilter: document.getElementById('test-filter'),
    noTestDataMsg: document.getElementById('no-test-data-msg'),
    
    // Settings
    evalFormatRadios: document.getElementsByName('eval-format'),
    globalAInput: document.getElementById('global-a-threshold'),
    globalBInput: document.getElementById('global-b-threshold'),
    applyGlobalBtn: document.getElementById('apply-global-btn'),
    specificSettingsTable: document.getElementById('specific-settings-table'),
    saveSpecificBtn: document.getElementById('save-specific-btn'),
    
    // Auto Adjust
    targetACount: document.getElementById('target-a-count'),
    autoAdjustTarget: document.getElementById('auto-adjust-target'),
    autoAdjustBtn: document.getElementById('auto-adjust-btn'),
    autoAdjustResult: document.getElementById('auto-adjust-result'),
    
    // Dashboard Stats
    dashStudentCount: document.getElementById('dash-student-count'),
    dashSubjectCount: document.getElementById('dash-subject-count'),
    dashTestCount: document.getElementById('dash-test-count'),
    
    // Export
    exportExcelBtn: document.getElementById('export-excel-btn'),
    
    toast: document.getElementById('toast')
};

let tplColumns = []; // Array of string column names

// --- Initialization ---
function init() {
    window.onerror = function(msg, url, lineNo, columnNo, error) {
        showToast('System Error: ' + msg, 'error');
        console.error(msg, url, lineNo, columnNo, error);
        return false;
    };
    loadState();
    
    // Cleanup any existing NaN scores in case they were saved previously
    state.students.forEach(s => {
        for (const key in s.scores) {
            if (isNaN(s.scores[key]) || s.scores[key] === null) {
                delete s.scores[key];
            }
        }
    });
    saveState();
    setupEventListeners();
    updateUI();
}

// --- Event Listeners ---
function setupEventListeners() {
    // Navigation
    els.navItems.forEach(item => {
        item.addEventListener('click', () => {
            els.navItems.forEach(n => n.classList.remove('active'));
            item.classList.add('active');
            
            els.sections.forEach(s => s.classList.remove('active'));
            document.getElementById(item.dataset.target).classList.add('active');
            
            document.getElementById('page-title').textContent = item.textContent.trim();
        });
    });

    // CSV Builder
    if (els.addTplColBtn) {
        els.addTplColBtn.addEventListener('click', () => {
            const subject = els.tplSubject.value.trim();
            const testName = els.tplTestName.value.trim();
            
            if (!subject || !testName) {
                showToast('教科とテスト名を入力してください', 'error');
                return;
            }
            
            const col = `${subject}_${testName}`;
            if (!tplColumns.includes(col)) {
                tplColumns.push(col);
                renderTplColumns();
                els.tplTestName.value = ''; // clear test name for next entry
            } else {
                showToast('すでに追加されています', 'error');
            }
        });
    }

    // Generate Excel
    if (els.generateExcelBtn) {
        els.generateExcelBtn.addEventListener('click', generateInitialExcel);
    }
    if (els.downloadSampleBtn) {
        els.downloadSampleBtn.addEventListener('click', generateSampleExcel);
    }

    // File Upload (Drag & Drop)
    els.dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        els.dropZone.classList.add('active');
    });
    els.dropZone.addEventListener('dragleave', () => {
        els.dropZone.classList.remove('active');
    });
    els.dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        els.dropZone.classList.remove('active');
        if (e.dataTransfer.files.length) {
            handleFileUpload(e.dataTransfer.files[0]);
        }
    });
    els.fileUpload.addEventListener('change', (e) => {
        if (e.target.files.length) {
            handleFileUpload(e.target.files[0]);
        }
    });
    
    // Clear Data
    els.clearDataBtn.addEventListener('click', () => {
        if(confirm('すべてのデータを消去しますか？（設定も初期化されます）')) {
            state.students = [];
            state.tests = [];
            state.overallThresholds = {};
            els.fileUpload.value = '';
            tplColumns = [];
            renderTplColumns();
            localStorage.removeItem('schoolEvalState'); // Clear local storage
            updateUI();
            showToast('データをクリアしました');
        }
    });

    // Settings
    els.evalFormatRadios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            state.settings.evalType = e.target.value === 'alphabet' ? 'ABC' : '123';
            saveState();
            renderTestScoresTable(); // Re-render to show new format
        });
    });

    els.applyGlobalBtn.addEventListener('click', () => {
        const a = parseInt(els.globalAInput.value);
        const b = parseInt(els.globalBInput.value);
        
        if (isNaN(a) || isNaN(b) || a <= b) {
            showToast('エラー: Aの基準はBの基準より高く設定してください', 'error');
            return;
        }
        
        state.settings.globalA = a;
        state.settings.globalB = b;
        
        // Apply to all tests
        state.tests.forEach(t => {
            t.thresholdA = a;
            t.thresholdB = b;
        });
        
        // Apply to all overall thresholds
        for (const key in state.overallThresholds) {
            state.overallThresholds[key].a = a;
            state.overallThresholds[key].b = b;
        }
        
        saveState();
        updateUI();
        showToast('基本設定をすべてのテストと総合評定に一括適用しました');
    });

    els.subjectFilter.addEventListener('change', () => {
        populateTestFilter();
        renderTestScoresTable();
    });
    
    els.testFilter.addEventListener('change', renderTestScoresTable);
    
    els.saveSpecificBtn.addEventListener('click', saveSpecificSettings);
    
    els.autoAdjustBtn.addEventListener('click', autoAdjustThresholds);

    els.exportExcelBtn.addEventListener('click', exportResultsToExcel);
}

// --- Functions ---

function showToast(message, type = 'success') {
    els.toast.textContent = message;
    els.toast.className = `toast ${type === 'error' ? 'toast-error' : 'toast-success'}`;
    els.toast.style.display = 'block';
    
    setTimeout(() => {
        els.toast.style.display = 'none';
    }, 3000);
}

// --- Local Storage Management ---
function saveState() {
    try {
        localStorage.setItem('schoolEvalState', JSON.stringify(state));
    } catch (e) {
        console.error('LocalStorageへの保存に失敗しました', e);
    }
}

function loadState() {
    try {
        const saved = localStorage.getItem('schoolEvalState');
        if (saved) {
            const parsed = JSON.parse(saved);
            // Merge carefully to ensure structure matches current version
            if (parsed.students) state.students = parsed.students;
            if (parsed.tests) state.tests = parsed.tests;
            if (parsed.settings) state.settings = { ...state.settings, ...parsed.settings };
            if (parsed.overallThresholds) state.overallThresholds = parsed.overallThresholds;
        }
    } catch (e) {
        console.error('LocalStorageの読み込みに失敗しました', e);
    }
}

// --- CSV Builder ---
function renderTplColumns() {
    els.tplColumnsList.innerHTML = '';
    tplColumns.forEach((col, idx) => {
        const badge = document.createElement('div');
        badge.className = 'eval-badge bg-blue flex-gap';
        badge.style.alignItems = 'center';
        badge.style.padding = '4px 8px';
        badge.innerHTML = `
            <span>${col}</span>
            <i class="ph ph-x" style="cursor: pointer; margin-left: 4px;" data-idx="${idx}"></i>
        `;
        badge.querySelector('.ph-x').addEventListener('click', (e) => {
            const index = e.target.getAttribute('data-idx');
            tplColumns.splice(index, 1);
            renderTplColumns();
        });
        els.tplColumnsList.appendChild(badge);
    });
}

function generateInitialExcel() {
    const size = parseInt(els.classSizeInput.value) || 35;
    const wb = XLSX.utils.book_new();
    
    // Group tplColumns by subject
    const subjects = {};
    tplColumns.forEach(col => {
        // col is in format: "国語_テスト名"
        const parts = col.split('_');
        const subject = parts[0];
        const testCol = parts.slice(1).join('_');
        
        if (!subjects[subject]) subjects[subject] = [];
        subjects[subject].push(testCol);
    });
    
    // Default sheet if no custom columns
    if (Object.keys(subjects).length === 0) {
        subjects['総合'] = [];
    }
    
    Object.keys(subjects).forEach(subj => {
        const headers = ['出席番号', '名前', 'ふりがな'].concat(subjects[subj]);
        const aoa = [headers];
        for (let i = 1; i <= size; i++) {
            let row = [i, '', ''];
            for (let j = 0; j < subjects[subj].length; j++) row.push('');
            aoa.push(row);
        }
        const wsKnow = XLSX.utils.aoa_to_sheet(aoa);
        const wsThink = XLSX.utils.aoa_to_sheet(aoa); // Deep copy of empty rows is naturally handled by creating from same aoa
        XLSX.utils.book_append_sheet(wb, wsKnow, `${subj}_知識`);
        XLSX.utils.book_append_sheet(wb, wsThink, `${subj}_表現`);
    });
    
    XLSX.writeFile(wb, "入力用テンプレート.xlsx");
    showToast('Excelテンプレートをダウンロードしました');
}

function generateSampleExcel() {
    const wb = XLSX.utils.book_new();
    
    const sampleNames = [
        ['1', '山田 太郎', 'やまだ たろう'],
        ['2', '佐藤 花子', 'さとう はなこ'],
        ['3', '鈴木 一郎', 'すずき いちろう'],
        ['4', '田中 実', 'たなか みのる'],
        ['5', '伊藤 美咲', 'いとう みさき']
    ];
    
    // Japanese Subject
    const jpHeaders = ['出席番号', '名前', 'ふりがな', '1学期末'];
    const jpKnowScores = [['95'], ['60'], ['40'], ['88'], ['100']];
    const jpThinkScores = [['85'], ['70'], ['50'], ['92'], ['100']];
    
    const jpKnowAoa = [jpHeaders];
    const jpThinkAoa = [jpHeaders];
    sampleNames.forEach((nameRow, i) => {
        jpKnowAoa.push([...nameRow, ...jpKnowScores[i]]);
        jpThinkAoa.push([...nameRow, ...jpThinkScores[i]]);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(jpKnowAoa), "国語_知識");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(jpThinkAoa), "国語_表現");
    
    // Math Subject
    const mathHeaders = ['出席番号', '名前', 'ふりがな', '単元テスト1'];
    const mathKnowScores = [['100'], ['80'], ['35'], ['75'], ['95']];
    const mathThinkScores = [['90'], ['65'], ['45'], ['80'], ['100']];
    
    const mathKnowAoa = [mathHeaders];
    const mathThinkAoa = [mathHeaders];
    sampleNames.forEach((nameRow, i) => {
        mathKnowAoa.push([...nameRow, ...mathKnowScores[i]]);
        mathThinkAoa.push([...nameRow, ...mathThinkScores[i]]);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mathKnowAoa), "算数_知識");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mathThinkAoa), "算数_表現");
    
    XLSX.writeFile(wb, "テスト成績サンプル.xlsx");
    showToast('テスト成績サンプルExcelをダウンロードしました');
}

function handleFileUpload(file) {
    const reader = new FileReader();
    
    reader.onload = function(e) {
        const data = new Uint8Array(e.target.result);
        try {
            const workbook = XLSX.read(data, {type: 'array'});
            
            // Process every sheet as a subject
            workbook.SheetNames.forEach(sheetName => {
                const worksheet = workbook.Sheets[sheetName];
                const jsonData = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
                processUploadedData(jsonData, sheetName);
            });
            
            showToast('データを読み込みました');
        } catch (error) {
            console.error(error);
            showToast('ファイルの読み込みに失敗しました', 'error');
        }
    };
    
    reader.readAsArrayBuffer(file);
    // Reset file input
    els.fileUpload.value = '';
}

function processUploadedData(data, sheetName) {
    if (!data || data.length === 0) return;
    
    const headers = Object.keys(data[0]);
    
    // Parse Subject and Perspective from Sheet Name (e.g. 国語_知識 or 国語_表現)
    let actualSubject = sheetName;
    let actualPerspective = '総合';
    
    if (sheetName.includes('_') || sheetName.includes('＿')) {
        const delim = sheetName.includes('_') ? '_' : '＿';
        const parts = sheetName.split(delim);
        actualSubject = parts[0];
        const persStr = parts[1];
        if (persStr.includes('知識') || persStr.includes('知・技')) actualPerspective = '知・技';
        else if (persStr.includes('表現') || persStr.includes('思考') || persStr.includes('思・判・表')) actualPerspective = '思・判・表';
        else actualPerspective = persStr; // Fallback
    }
    
    // Identify test columns (anything other than basic info)
    const basicCols = ['出席番号', '名前', 'ふりがな'];
    const testCols = headers.filter(h => !basicCols.includes(h) && !h.startsWith('[総合]'));
    
    // Register tests if they don't exist
    testCols.forEach(col => {
        const testName = col;
        const fullId = `${actualSubject}_${testName}_${actualPerspective}`;
        
        if (!state.tests.find(t => t.id === fullId)) {
            state.tests.push({
                id: fullId,
                subject: actualSubject,
                testName: testName,
                perspective: actualPerspective,
                maxScore: 100, // Default
                thresholdA: state.settings.globalA,
                thresholdB: state.settings.globalB
            });
        }
    });
    
    // Process students
    data.forEach(row => {
        const numStr = row['出席番号'];
        if (!numStr && numStr !== 0) return; // Skip empty rows
        
        const num = parseInt(numStr);
        let student = state.students.find(s => s.number === num);
        
        if (!student) {
            student = {
                id: 'std_' + num,
                number: num,
                name: row['名前'] || '',
                kana: row['ふりがな'] || '',
                scores: {}
            };
            state.students.push(student);
        } else {
            // Update name if provided
            if (row['名前']) student.name = row['名前'];
            if (row['ふりがな']) student.kana = row['ふりがな'];
        }
        
        // Update scores
        testCols.forEach(col => {
            const val = row[col];
            if (val !== "" && val !== undefined && val !== null) {
                const parsed = parseFloat(val);
                if (!isNaN(parsed)) {
                    const fullId = `${actualSubject}_${col}_${actualPerspective}`;
                    student.scores[fullId] = parsed;
                }
            }
        });
    });
    
    // --- New Logic: Double scores if max <= 50 ---
    let doubledTests = [];
    testCols.forEach(col => {
        const fullId = `${actualSubject}_${col}_${actualPerspective}`;
        let maxScore = -1;
        
        // Find max score for this test
        state.students.forEach(s => {
            if (s.scores[fullId] !== undefined) {
                if (s.scores[fullId] > maxScore) maxScore = s.scores[fullId];
            }
        });
        
        // If the highest score achieved is 50 or below, assume it's a 50-point test and double it.
        if (maxScore > 0 && maxScore <= 50) {
            doubledTests.push(col);
            state.students.forEach(s => {
                if (s.scores[fullId] !== undefined) {
                    s.scores[fullId] = s.scores[fullId] * 2;
                }
            });
        }
    });
    
    if (doubledTests.length > 0) {
        showToast(`${actualSubject}(${actualPerspective})の ${doubledTests.length}件のテストを100点満点に換算(2倍)しました`);
    }
    
    state.students.sort((a, b) => a.number - b.number);
    
    saveState();
    updateUI();
}

function getEvaluation(score, testId) {
    if (score === undefined || score === null || isNaN(score)) return '-';
    
    const test = state.tests.find(t => t.id === testId);
    if (!test) return '-';
    
    const isNum = state.settings.evalType === '123';
    
    if (score >= test.thresholdA) return isNum ? '3' : 'A';
    if (score >= test.thresholdB) return isNum ? '2' : 'B';
    return isNum ? '1' : 'C';
}

function getEvalClass(score, testId) {
    if (score === undefined || score === null || isNaN(score)) return '';
    const test = state.tests.find(t => t.id === testId);
    if (!test) return '';
    
    if (score >= test.thresholdA) return 'eval-a';
    if (score >= test.thresholdB) return 'eval-b';
    return 'eval-c';
}

// --- Rendering UI ---

function getOverallEvaluationData(student, subject, perspective) {
    const relevantTests = state.tests.filter(t => t.subject === subject && t.perspective === perspective);
    if (relevantTests.length === 0) return null;
    
    let sum = 0;
    let count = 0;
    
    relevantTests.forEach(t => {
        const score = student.scores[t.id];
        if (score !== undefined && !isNaN(score)) {
            sum += score;
            count++;
        }
    });
    
    if (count === 0) return null;
    
    const average = Math.round((sum / count) * 10) / 10;
    const key = `${subject}_${perspective}`;
    
    let threshA = state.settings.globalA;
    let threshB = state.settings.globalB;
    
    if (state.overallThresholds[key]) {
        threshA = state.overallThresholds[key].a;
        threshB = state.overallThresholds[key].b;
    }
    
    const isNum = state.settings.evalType === '123';
    let evalStr = isNum ? '1' : 'C';
    let evalCls = 'eval-c';
    
    if (average >= threshA) {
        evalStr = isNum ? '3' : 'A';
        evalCls = 'eval-a';
    } else if (average >= threshB) {
        evalStr = isNum ? '2' : 'B';
        evalCls = 'eval-b';
    }
    
    return { average, evalStr, evalCls };
}

function updateUI() {
    renderDashboardStats();
    renderDataPreview();
    populateSubjectFilter();
    populateTestFilter();
    updateSettingsUI();
    renderTestScoresTable();
}

function renderDashboardStats() {
    els.dashStudentCount.textContent = `${state.students.length}名`;
    
    const subjects = new Set(state.tests.map(t => t.subject));
    els.dashSubjectCount.textContent = `${subjects.size}教科`;
    
    // testName でユニークにカウント
    const testNames = new Set(state.tests.map(t => `${t.subject}_${t.testName}`));
    els.dashTestCount.textContent = `${testNames.size}回`;
}

function renderDataPreview() {
    if (state.students.length === 0) {
        els.dataPreviewContainer.style.display = 'none';
        return;
    }
    
    els.dataPreviewContainer.style.display = 'block';
    const thead = els.dataPreviewTable.querySelector('thead');
    const tbody = els.dataPreviewTable.querySelector('tbody');
    
    thead.innerHTML = '';
    tbody.innerHTML = '';
    
    // Headers
    let hr = '<tr><th>出席番号</th><th>名前</th>';
    state.tests.forEach(t => {
        hr += `<th>${t.subject}<br><small>${t.testName}(${t.perspective})</small></th>`;
    });
    hr += '</tr>';
    thead.innerHTML = hr;
    
    // Rows (All students)
    state.students.forEach(s => {
        let tr = `<tr><td>${s.number}</td><td>${s.name}</td>`;
        state.tests.forEach(t => {
            const score = s.scores[t.id];
            tr += `<td>${score !== undefined ? score : '-'}</td>`;
        });
        tr += '</tr>';
        tbody.innerHTML += tr;
    });
}

function populateSubjectFilter() {
    const subjects = [...new Set(state.tests.map(t => t.subject))];
    const currentVal = els.subjectFilter.value;
    
    let html = '<option value="all">全教科</option>';
    subjects.forEach(s => {
        html += `<option value="${s}">${s}</option>`;
    });
    
    els.subjectFilter.innerHTML = html;
    
    // Restore value if exists
    if (subjects.includes(currentVal)) {
        els.subjectFilter.value = currentVal;
    }
}

function populateTestFilter() {
    const subject = els.subjectFilter.value;
    
    if (subject === 'all') {
        els.testFilter.style.display = 'none';
        els.testFilter.innerHTML = '<option value="all">全テスト</option>';
        return;
    }
    
    els.testFilter.style.display = 'inline-block';
    const currentVal = els.testFilter.value;
    
    const subjectTests = state.tests.filter(t => t.subject === subject);
    const testNames = [...new Set(subjectTests.map(t => t.testName))];
    
    let html = '<option value="all">全テスト</option>';
    testNames.forEach(name => {
        html += `<option value="${name}">${name}</option>`;
    });
    
    els.testFilter.innerHTML = html;
    
    if (testNames.includes(currentVal)) {
        els.testFilter.value = currentVal;
    }
}

function updateSettingsUI() {
    els.globalAInput.value = state.settings.globalA;
    els.globalBInput.value = state.settings.globalB;
    
    const htmlVal = state.settings.evalType === 'ABC' ? 'alphabet' : 'numeric';
    const radio = document.querySelector(`input[name="eval-format"][value="${htmlVal}"]`);
    if (radio) radio.checked = true;
    
    // Populate adjust test select with overall subjects
    const select = els.autoAdjustTarget;
    select.innerHTML = '<option value="all">-- すべての教科・観点 --</option>';
    
    // Get unique subject_perspective combos
    const combos = [];
    state.tests.forEach(t => {
        const key = `${t.subject}_${t.perspective}`;
        if (!combos.includes(key)) combos.push(key);
    });
    
    combos.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c;
        const [subj, pers] = c.split('_');
        opt.textContent = `${subj} - ${pers} (総合)`;
        select.appendChild(opt);
    });
    
    renderSpecificSettingsTable(combos);
}

function renderSpecificSettingsTable(combos) {
    const tbody = document.querySelector('#specific-settings-table tbody');
    tbody.innerHTML = '';
    
    if (state.tests.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">テストデータがありません</td></tr>';
        return;
    }
    
    const subjects = [...new Set(state.tests.map(t => t.subject))];
    
    subjects.forEach(subj => {
        // Individual tests for this subject
        const subjTests = state.tests.filter(t => t.subject === subj);
        subjTests.forEach(t => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${t.subject}</td>
                <td>${t.testName}</td>
                <td><span class="badge ${t.perspective.includes('知') ? 'bg-blue' : 'bg-green'}">${t.perspective}</span></td>
                <td>${t.maxScore}</td>
                <td><input type="number" class="form-control" data-test-id="${t.id}" data-type="A" value="${t.thresholdA}" min="0" max="100" style="width:80px"></td>
                <td><input type="number" class="form-control" data-test-id="${t.id}" data-type="B" value="${t.thresholdB}" min="0" max="100" style="width:80px"></td>
            `;
            tbody.appendChild(tr);
        });
        
        // Overall entries for this subject
        const perspectives = [...new Set(subjTests.map(t => t.perspective))];
        perspectives.forEach(pers => {
            const key = `${subj}_${pers}`;
            const threshA = state.overallThresholds[key] ? state.overallThresholds[key].a : state.settings.globalA;
            const threshB = state.overallThresholds[key] ? state.overallThresholds[key].b : state.settings.globalB;
            
            const tr = document.createElement('tr');
            tr.style.backgroundColor = '#F5F7FF';
            tr.innerHTML = `
                <td>${subj}</td>
                <td><strong>[総合]</strong></td>
                <td><span class="badge ${pers.includes('知') ? 'bg-blue' : 'bg-green'}">${pers}</span></td>
                <td>-</td>
                <td><input type="number" class="form-control" data-overall-key="${key}" data-type="A" value="${threshA}" min="0" max="100" step="0.1" style="width:80px; border-color: var(--primary);"></td>
                <td><input type="number" class="form-control" data-overall-key="${key}" data-type="B" value="${threshB}" min="0" max="100" step="0.1" style="width:80px; border-color: var(--primary);"></td>
            `;
            tbody.appendChild(tr);
        });
    });
}

function renderTestScoresTable() {
    const subject = els.subjectFilter.value;
    const testNameFilter = els.testFilter.value;
    
    const thead = els.testScoresTable.querySelector('thead');
    const tbody = els.testScoresTable.querySelector('tbody');
    
    if (state.tests.length === 0 || state.students.length === 0) {
        els.testScoresTable.style.display = 'none';
        els.noTestDataMsg.style.display = 'flex';
        return;
    }
    
    els.testScoresTable.style.display = 'table';
    els.noTestDataMsg.style.display = 'none';
    
    // Filter tests
    let displayTests = state.tests;
    if (subject !== 'all') {
        displayTests = displayTests.filter(t => t.subject === subject);
        if (testNameFilter !== 'all') {
            displayTests = displayTests.filter(t => t.testName === testNameFilter);
        }
    }
    
    // Group tests by subject for displaying overall evaluations
    const subjectsToDisplay = [...new Set(displayTests.map(t => t.subject))];
    
    // Table Headers
    let hr1 = '<tr><th rowspan="2" style="min-width:60px;">出席<br>番号</th><th rowspan="2" style="min-width:120px;">名前</th>';
    let hr2 = '<tr>';
    
    displayTests.forEach(t => {
        hr1 += `<th colspan="2" class="text-center" style="background-color: #F3F4F6;">${t.subject}<br>${t.testName} (${t.perspective})</th>`;
        hr2 += '<th class="text-center" style="background-color: #F9FAFB;">点数</th><th class="text-center" style="background-color: #F9FAFB;">評定</th>';
    });
    
    // Append Overall columns for each subject
    const overallHeaders = [];
    subjectsToDisplay.forEach(subj => {
        const perspectives = [...new Set(state.tests.filter(t => t.subject === subj).map(t => t.perspective))];
        perspectives.forEach(pers => {
            overallHeaders.push({ subject: subj, perspective: pers });
            hr1 += `<th colspan="2" class="text-center" style="background-color: #E0E7FF; color: var(--primary);">[総合] ${subj}<br>${pers}</th>`;
            hr2 += '<th class="text-center" style="background-color: #EEF2FF;">平均点</th><th class="text-center" style="background-color: #EEF2FF;">最終評定</th>';
        });
    });
    
    hr1 += '</tr>';
    hr2 += '</tr>';
    thead.innerHTML = hr1 + hr2;
    
    // Table Body
    tbody.innerHTML = '';
    state.students.forEach(s => {
        let tr = `<tr><td>${s.number}</td><td>${s.name}</td>`;
        
        // Individual tests
        displayTests.forEach(t => {
            const score = s.scores[t.id];
            const evalResult = getEvaluation(score, t.id);
            const evalCls = getEvalClass(score, t.id);
            
            tr += `<td class="text-center">${score !== undefined ? score : '-'}</td>`;
            tr += `<td class="text-center"><span class="eval-badge ${evalCls}">${evalResult}</span></td>`;
        });
        
        // Overall evaluations
        overallHeaders.forEach(oh => {
            const overall = getOverallEvaluationData(s, oh.subject, oh.perspective);
            if (overall) {
                tr += `<td class="text-center" style="background-color: #F5F7FF; font-weight: bold;">${overall.average}</td>`;
                tr += `<td class="text-center" style="background-color: #F5F7FF;"><span class="eval-badge ${overall.evalCls}" style="transform: scale(1.1);">${overall.evalStr}</span></td>`;
            } else {
                tr += `<td class="text-center" style="background-color: #F5F7FF;">-</td><td class="text-center" style="background-color: #F5F7FF;">-</td>`;
            }
        });
        
        tr += '</tr>';
        tbody.innerHTML += tr;
    });
}

function saveSpecificSettings() {
    const inputs = document.querySelectorAll('#specific-settings-table input[type="number"]');
    inputs.forEach(input => {
        const testId = input.getAttribute('data-test-id');
        const overallKey = input.getAttribute('data-overall-key');
        const type = input.getAttribute('data-type');
        const val = parseFloat(input.value);
        
        if (isNaN(val)) return;
        
        if (testId) {
            const test = state.tests.find(t => t.id === testId);
            if (test) {
                if (type === 'A') test.thresholdA = val;
                if (type === 'B') test.thresholdB = val;
            }
        } else if (overallKey) {
            if (!state.overallThresholds[overallKey]) {
                state.overallThresholds[overallKey] = {
                    a: state.settings.globalA,
                    b: state.settings.globalB
                };
            }
            if (type === 'A') state.overallThresholds[overallKey].a = val;
            if (type === 'B') state.overallThresholds[overallKey].b = val;
        }
    });
    
    saveState();
    showToast('教科・テスト個別設定を保存しました');
    updateSettingsUI(); // re-render to catch input value bindings
    renderTestScoresTable(); // Re-render to reflect new evaluations
}

function autoAdjustThresholds() {
    const key = els.autoAdjustTarget.value;
    const targetA = parseInt(els.targetACount.value);
    
    if (!key) {
        showToast('対象を選択してください', 'error');
        return;
    }
    if (isNaN(targetA) || targetA <= 0) {
        showToast('A判定の人数を正しく入力してください', 'error');
        return;
    }
    
    const combos = [];
    state.tests.forEach(t => {
        const c = `${t.subject}_${t.perspective}`;
        if (!combos.includes(c)) combos.push(c);
    });
    
    const keysToAdjust = key === 'all' ? combos : [key];
    
    keysToAdjust.forEach(k => {
        const [subj, pers] = k.split('_');
        
        // Collect all overall averages for this combo
        const scores = [];
        state.students.forEach(s => {
            const overall = getOverallEvaluationData(s, subj, pers);
            if (overall && overall.average !== null) {
                scores.push(overall.average);
            }
        });
        
        if (scores.length > 0) {
            // Sort descending
            scores.sort((a, b) => b - a);
            
            let newThreshA = 0;
            if (targetA > scores.length) {
                newThreshA = scores[scores.length - 1]; // everyone gets A
            } else {
                newThreshA = scores[targetA - 1]; // exact target score
            }
            
            let newThreshB = state.settings.globalB;
            if (newThreshA <= newThreshB) {
                newThreshB = Math.max(0, newThreshA - 20);
            }
            
            if (!state.overallThresholds[k]) {
                state.overallThresholds[k] = {
                    a: newThreshA,
                    b: newThreshB
                };
            } else {
                state.overallThresholds[k].a = newThreshA;
                if (state.overallThresholds[k].b >= newThreshA) {
                    state.overallThresholds[k].b = newThreshB;
                }
            }
        }
    });
    
    els.autoAdjustResult.style.display = 'block';
    els.autoAdjustResult.textContent = key === 'all' 
        ? `すべての総合A判定閾値を、上位${targetA}人がAになるよう自動調整しました。`
        : `選択した項目の総合A判定閾値を自動調整しました。`;
    
    setTimeout(() => {
        els.autoAdjustResult.style.display = 'none';
    }, 5000);
    
    saveState();
    showToast('自動調整が完了しました');
    updateSettingsUI();
    renderTestScoresTable();
}

function exportResultsToExcel() {
    if (state.students.length === 0) {
        showToast('出力するデータがありません', 'error');
        return;
    }
    
    const wb = XLSX.utils.book_new();
    const subjects = [...new Set(state.tests.map(t => t.subject))];
    
    if (subjects.length === 0) {
        // Just export roster if no tests
        const aoa = [['出席番号', '名前', 'ふりがな']];
        state.students.forEach(s => aoa.push([s.number, s.name, s.kana]));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '名簿');
    } else {
        subjects.forEach(subj => {
            const aoa = [];
            const subjTests = state.tests.filter(t => t.subject === subj);
            const perspectives = [...new Set(subjTests.map(t => t.perspective))];
            
            // Build Headers for Overall Only
            const headerRow1 = ['出席番号', '名前', 'ふりがな'];
            
            perspectives.forEach(pers => {
                headerRow1.push(`[総合] ${pers}_平均点`);
                headerRow1.push(`[総合] ${pers}_ABC評定`);
                headerRow1.push(`[総合] ${pers}_321評定`);
            });
            
            aoa.push(headerRow1);
            
            // Build Data Rows
            state.students.forEach(s => {
                const row = [s.number, s.name, s.kana];
                
                // Overall evaluation only
                perspectives.forEach(pers => {
                    const overall = getOverallEvaluationData(s, subj, pers);
                    if (overall && overall.average !== null) {
                        row.push(overall.average);
                        
                        const key = `${subj}_${pers}`;
                        let threshA = state.settings.globalA;
                        let threshB = state.settings.globalB;
                        if (state.overallThresholds && state.overallThresholds[key]) {
                            threshA = state.overallThresholds[key].a;
                            threshB = state.overallThresholds[key].b;
                        }
                        
                        let evalABC = '-';
                        let eval123 = '-';
                        if (overall.average >= threshA) {
                            evalABC = 'A'; eval123 = '3';
                        } else if (overall.average >= threshB) {
                            evalABC = 'B'; eval123 = '2';
                        } else {
                            evalABC = 'C'; eval123 = '1';
                        }
                        
                        row.push(evalABC);
                        row.push(eval123);
                    } else {
                        row.push('');
                        row.push('');
                        row.push('');
                    }
                });
                
                aoa.push(row);
            });
            
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), subj);
        });
    }
    
    XLSX.writeFile(wb, "成績_評定結果.xlsx");
    showToast('Excelファイルを出力しました');
}

// Boot
init();
