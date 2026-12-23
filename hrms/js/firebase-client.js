(function bootstrapFirebaseHrHub(global) {
    'use strict';

    if (!global.firebase || !global.HRHUB_FIREBASE_CONFIG) {
        global.firebaseInitError = new Error('Firebase SDK or configuration is missing.');
        return;
    }

    const app = global.firebase.apps.length ? global.firebase.app() : global.firebase.initializeApp(global.HRHUB_FIREBASE_CONFIG);
    const auth = app.auth();
    const db = app.firestore();
    const functions = app.functions();
    const storage = app.storage();
    const authReady = Promise.resolve(global.CMBTabSession?.prepareCompat(auth))
        .then(() => new Promise(resolve => auth.onAuthStateChanged(() => resolve())));

    function plain(value) {
        if (value == null) return value;
        if (value && typeof value.toDate === 'function') return value.toDate().toISOString();
        if (Array.isArray(value)) return value.map(plain);
        if (typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
        return value;
    }

    function rememberIndexError(error, collectionName = '') {
        const code = String(error?.code || '');
        const message = String(error?.message || error || '');
        if (!code.includes('failed-precondition') && !/requires an index|index.*building/i.test(message)) return;
        const match = message.match(/https:\/\/console\.firebase\.google\.com\/[^\s)\]"']+/i);
        try {
            const key = 'hrhub_firestore_index_errors';
            const existing = JSON.parse(global.localStorage?.getItem(key) || '[]');
            const item = { collection: collectionName || 'Unknown collection', message, url: match?.[0] || '', detected_at: new Date().toISOString() };
            const unique = [item, ...existing.filter(row => row.url ? row.url !== item.url : row.message !== item.message)].slice(0, 100);
            global.localStorage?.setItem(key, JSON.stringify(unique));
        } catch {}
    }

    function resultError(error, collectionName = '') {
        rememberIndexError(error, collectionName);
        const code = String(error?.code || 'firebase/error').replace(/^firebase\//, '').replace(/^functions\//, '');
        return { data: null, error: { code, message: error?.message || String(error), details: error?.details || null } };
    }

    function normalizePayload(payload) {
        const row = plain(payload || {});
        Object.keys(row).forEach(key => row[key] === undefined && delete row[key]);
        return row;
    }

    class FirestoreQueryBuilder {
        constructor(collectionName) {
            this.collectionName = collectionName;
            this.action = 'select';
            this.columns = '*';
            this.payload = null;
            this.filters = [];
            this.orders = [];
            this.maxRows = null;
            this.rangeValue = null;
            this.cardinality = 'many';
            this.countMode = null;
            this.head = false;
            this.returnRows = false;
        }

        select(columns = '*', options = {}) {
            this.columns = columns || '*';
            this.countMode = options?.count || this.countMode;
            this.head = Boolean(options?.head);
            if (this.action !== 'select') this.returnRows = true;
            return this;
        }
        insert(payload) { this.action = 'insert'; this.payload = Array.isArray(payload) ? payload : [payload]; return this; }
        upsert(payload, options = {}) { this.action = 'upsert'; this.payload = Array.isArray(payload) ? payload : [payload]; this.upsertOptions = options; return this; }
        update(payload) { this.action = 'update'; this.payload = payload; return this; }
        delete() { this.action = 'delete'; return this; }
        eq(field, value) { this.filters.push([field === 'staff.organization_id' ? 'organization_id' : field, '==', value]); return this; }
        neq(field, value) { this.filters.push([field, '!=', value]); return this; }
        gt(field, value) { this.filters.push([field, '>', value]); return this; }
        gte(field, value) { this.filters.push([field, '>=', value]); return this; }
        lt(field, value) { this.filters.push([field, '<', value]); return this; }
        lte(field, value) { this.filters.push([field, '<=', value]); return this; }
        is(field, value) { this.filters.push([field, '==', value]); return this; }
        in(field, values) { this.filters.push([field, 'in', values]); return this; }
        contains(field, value) { this.filters.push([field, 'array-contains', value]); return this; }
        match(values = {}) { Object.entries(values).forEach(([field, value]) => this.eq(field, value)); return this; }
        filter(field, operator, value) {
            const operations = { eq: '==', neq: '!=', gt: '>', gte: '>=', lt: '<', lte: '<=', in: 'in', cs: 'array-contains' };
            this.filters.push([field, operations[operator] || operator, value]);
            return this;
        }
        not(field, operator, value) {
            if (operator === 'is' && value === null) this.filters.push([field, '!=', null]);
            else if (operator === 'eq') this.filters.push([field, '!=', value]);
            else this.filters.push([field, operator, value]);
            return this;
        }
        ilike(field, value) { this.filters.push([field, 'ilike', value]); return this; }
        or(expression) { this.orExpression = expression; return this; }
        order(field, options = {}) { this.orders.push([field, options.ascending === false ? 'desc' : 'asc']); return this; }
        limit(value) { this.maxRows = Number(value); return this; }
        range(from, to) { this.rangeValue = [Number(from), Number(to)]; return this; }
        single() { this.cardinality = 'single'; return this; }
        maybeSingle() { this.cardinality = 'maybeSingle'; return this; }
        then(resolve, reject) { return this.execute().then(resolve, reject); }

        buildQuery(filters = this.filters, applyWindow = true) {
            let query = db.collection(this.collectionName);
            for (const [field, operator, value] of filters) {
                if (operator === 'ilike') {
                    if (!String(value || '').includes('%')) query = query.where(field, '==', value);
                    continue;
                }
                query = query.where(field, operator, value);
            }
            // Sort after reading: Firestore orderBy excludes older documents
            // without that field and requires indexes for many filtered screens.
            const needsLocalFiltering = this.filters.some(([, operator, value]) => operator === 'ilike' && String(value || '').includes('%')) || Boolean(this.orExpression);
            const needed = applyWindow && !needsLocalFiltering && !this.orders.length ? (this.rangeValue ? this.rangeValue[1] + 1 : this.maxRows) : null;
            if (Number.isFinite(needed) && needed > 0) query = query.limit(needed);
            return query;
        }

        filterLocally(rows, applyWindow = true) {
            let output = rows;
            for (const [field, operator, value] of this.filters) {
                output = output.filter(row => {
                    const actual = row[field];
                    if (operator === 'ilike') {
                        const pattern = String(value || '').replace(/^%|%$/g, '').toLowerCase();
                        return String(actual || '').toLowerCase().includes(pattern);
                    }
                    if (actual === undefined) return false;
                    if (operator === '==') return actual === value;
                    if (operator === '!=') return actual !== value;
                    if (operator === '>') return actual > value;
                    if (operator === '>=') return actual >= value;
                    if (operator === '<') return actual < value;
                    if (operator === '<=') return actual <= value;
                    if (operator === 'in') return value.includes(actual);
                    if (operator === 'array-contains') return Array.isArray(actual) && actual.includes(value);
                    return true;
                });
            }
            if (this.orExpression) {
                const choices = String(this.orExpression).split(',').map(part => {
                    const match = part.match(/^([^.]+)\.(eq|ilike)\.(.*)$/);
                    return match && { field: match[1], op: match[2], value: match[3].replace(/^%|%$/g, '') };
                }).filter(Boolean);
                output = output.filter(row => choices.some(choice => choice.op === 'eq'
                    ? String(row[choice.field]) === choice.value
                    : String(row[choice.field] || '').toLowerCase().includes(choice.value.toLowerCase())));
            }
            if (applyWindow && this.rangeValue) output = output.slice(this.rangeValue[0], this.rangeValue[1] + 1);
            else if (applyWindow && Number.isFinite(this.maxRows) && this.maxRows > 0) output = output.slice(0, this.maxRows);
            return output;
        }

        project(row) {
            if (!row || this.columns === '*' || String(this.columns).includes('(')) return row;
            const fields = String(this.columns).split(',').map(item => item.trim()).filter(Boolean);
            return Object.fromEntries(fields.filter(field => Object.prototype.hasOwnProperty.call(row, field)).map(field => [field, row[field]]));
        }

        relationSpecs() {
            const source = String(this.columns || '');
            const specs = [];
            const pattern = /([a-zA-Z_][\w]*)(?::([a-zA-Z_][\w]*))?(?:!inner)?\(([^)]*)\)/g;
            for (const match of source.matchAll(pattern)) {
                const alias = match[1];
                const token = match[2] || match[1];
                const fields = match[3].trim();
                const foreignKeys = {
                    organizations: 'organization_id', organization_id: 'organization_id',
                    staff_id: 'staff_id', supervisor_id: 'supervisor_id', approved_by: 'approved_by',
                    relieving_officer_id: 'relieving_officer_id', role_id: 'role_id'
                };
                const collections = {
                    organizations: 'organizations', organization_id: 'organizations', staff_id: 'staff',
                    supervisor_id: 'staff', approved_by: 'staff', relieving_officer_id: 'staff', role_id: 'roles'
                };
                specs.push({ alias, token, fields, foreignKey: foreignKeys[token], collection: collections[token] });
            }
            return specs;
        }

        async enrichRelations(rows) {
            const specs = this.relationSpecs();
            if (!specs.length || !rows.length) return rows;
            for (const spec of specs) {
                if (spec.token === 'staff' && this.collectionName === 'organizations') {
                    for (const row of rows) {
                        const snapshot = await db.collection('staff').where('organization_id', '==', row.id).get();
                        row[spec.alias] = spec.fields === 'count'
                            ? [{ count: snapshot.size }]
                            : snapshot.docs.map(doc => ({ id: doc.id, ...plain(doc.data()) }));
                    }
                    continue;
                }
                if (!spec.foreignKey || !spec.collection) continue;
                const ids = [...new Set(rows.map(row => row[spec.foreignKey]).filter(value => value != null).map(String))];
                const related = new Map();
                await Promise.all(ids.map(async id => {
                    const snapshot = await db.collection(spec.collection).doc(id).get();
                    if (snapshot.exists) related.set(id, { id: snapshot.id, ...plain(snapshot.data()) });
                }));
                rows.forEach(row => { row[spec.alias] = this.collectionName === 'appraisals' && spec.collection === 'roles' && row.role_snapshot
                    ? row.role_snapshot : related.get(String(row[spec.foreignKey])) || null; });
            }
            return rows;
        }

        shape(rows, count = null) {
            const projected = rows.map(row => this.project(row));
            if (this.head) return { data: null, error: null, count: count ?? projected.length };
            if (this.cardinality === 'single') {
                if (projected.length !== 1) return { data: null, error: { code: 'PGRST116', message: `Expected one row, found ${projected.length}.` }, count };
                return { data: projected[0], error: null, count };
            }
            if (this.cardinality === 'maybeSingle') {
                if (projected.length > 1) return { data: null, error: { code: 'PGRST116', message: `Expected at most one row, found ${projected.length}.` }, count };
                return { data: projected[0] || null, error: null, count };
            }
            return { data: projected, error: null, count };
        }

        async getDocuments(filters, applyWindow) {
            // Appraisals created by transactions may have no stored id field.
            // Their Firestore document key is the authoritative record ID.
            const appraisalId = this.collectionName === 'appraisals'
                && filters.find(([field, operator]) => field === 'id' && operator === '==');
            if (appraisalId) {
                const snapshot = await db.collection(this.collectionName).doc(String(appraisalId[2])).get();
                return snapshot.exists ? [snapshot] : [];
            }
            try {
                return (await this.buildQuery(filters, applyWindow).get()).docs;
            } catch (error) {
                if (filters.length < 2 || !/requires an index|index.*building/i.test(error?.message || '')) throw error;
                // Keep the organization/user boundary in Firestore. Remaining
                // conditions are rechecked locally before sorting or pagination.
                const scope = filters.find(([field]) => field === 'organization_id')
                    || filters.find(([field]) => ['staff_id', 'recipient_id', 'recipient_email', 'user_email'].includes(field))
                    || filters[0];
                return (await this.buildQuery([scope], false).get()).docs;
            }
        }

        async readRows() {
            const oversizedIndex = this.filters.findIndex(([, operator, value]) => operator === 'in' && Array.isArray(value) && value.length > 30);
            let documents;
            if (oversizedIndex < 0) {
                documents = await this.getDocuments(this.filters, !this.countMode);
            } else {
                const [field, operator, values] = this.filters[oversizedIndex];
                const chunks = [];
                for (let index = 0; index < values.length; index += 30) chunks.push(values.slice(index, index + 30));
                const batches = await Promise.all(chunks.map(chunk => {
                    const filters = this.filters.map((filter, index) => index === oversizedIndex ? [field, operator, chunk] : filter);
                    return this.getDocuments(filters, false);
                }));
                documents = [...new Map(batches.flat().map(doc => [doc.id, doc])).values()];
            }
            const rows = documents.map(doc => this.collectionName === 'appraisals'
                ? { ...plain(doc.data()), id: doc.id }
                : { id: doc.id, ...plain(doc.data()) });
            if (this.orders.length) {
                rows.sort((left, right) => {
                    for (const [field, direction] of this.orders) {
                        if (left[field] == null && right[field] == null) continue;
                        if (left[field] == null && right[field] != null) return 1;
                        if (right[field] == null && left[field] != null) return -1;
                        const comparison = left[field] === right[field] ? 0 : left[field] > right[field] ? 1 : -1;
                        if (comparison) return direction === 'desc' ? -comparison : comparison;
                    }
                    return String(left.id).localeCompare(String(right.id));
                });
            }
            if (this.countMode) this.matchedCount = this.filterLocally(rows, false).length;
            const pageRows = this.filterLocally(rows);
            await this.enrichRelations(pageRows);
            return pageRows;
        }

        async execute() {
            try {
                await authReady;
                if (this.action === 'select') {
                    const rows = await this.readRows();
                    return this.shape(rows, this.countMode ? this.matchedCount : null);
                }
                if (this.action === 'insert' || this.action === 'upsert') {
                    const saved = [];
                    for (const source of this.payload) {
                        const row = normalizePayload(source);
                        const suppliedId = row.id == null ? '' : String(row.id);
                        const ref = suppliedId ? db.collection(this.collectionName).doc(suppliedId) : db.collection(this.collectionName).doc();
                        row.id = suppliedId || ref.id;
                        if (this.action === 'upsert') await ref.set(row, { merge: true });
                        else await ref.set(row);
                        saved.push(row);
                    }
                    return this.shape(this.returnRows ? saved : []);
                }
                const rows = await this.readRows();
                if (!rows.length) return this.shape([]);
                if (this.collectionName === 'appraisals' && this.action === 'update') {
                    const changed = await db.runTransaction(async tx => {
                        const snapshots = await Promise.all(rows.map(row => tx.get(db.collection(this.collectionName).doc(String(row.id)))));
                        const updated = [];
                        snapshots.forEach(doc => {
                            if (!doc.exists) throw new Error('This appraisal is no longer available.');
                            const current = doc.data();
                            if (current.cycle_closed) throw new Error('HR has ended this appraisal cycle. Further changes are not allowed.');
                            const payload = normalizePayload(this.payload);
                            if ('self_rating' in payload || 'supervisor_rating' in payload || 'kpi_self_rating' in payload || 'kpi_supervisor_rating' in payload) global.HRSubmissionWindow?.assertOpen(current);
                            tx.update(doc.ref, payload);
                            updated.push({...current, ...payload, id: doc.id});
                        });
                        return updated;
                    });
                    return this.shape(this.returnRows ? changed : []);
                }
                const batch = db.batch();
                const changed = [];
                rows.forEach(row => {
                    const ref = db.collection(this.collectionName).doc(String(row.id));
                    if (this.action === 'delete') batch.delete(ref);
                    else {
                        const next = { ...row, ...normalizePayload(this.payload) };
                        batch.update(ref, normalizePayload(this.payload));
                        changed.push(next);
                    }
                });
                await batch.commit();
                return this.shape(this.returnRows ? (this.action === 'delete' ? rows : changed) : []);
            } catch (error) {
                return resultError(error, this.collectionName);
            }
        }
    }

    function mapUser(user) {
        return user ? { id: user.uid, email: user.email, user_metadata: { name: user.displayName }, ...user } : null;
    }

    function createAuthApi(authInstance, ready = Promise.resolve()) {
        return {
            async getSession() { await ready; const user = mapUser(authInstance.currentUser); return { data: { session: user ? { user, access_token: await authInstance.currentUser.getIdToken() } : null }, error: null }; },
            async getUser() { await ready; return { data: { user: mapUser(authInstance.currentUser) }, error: null }; },
            async signInWithPassword({ email, password }) { try { await ready; const value = await authInstance.signInWithEmailAndPassword(email, password); global.CMBTabSession?.grant(value.user); const user = mapUser(value.user); return { data: { user, session: { user, access_token: await value.user.getIdToken() } }, error: null }; } catch (error) { return resultError(error); } },
            async signUp({ email, password, options = {} }) { try { const value = await authInstance.createUserWithEmailAndPassword(email, password); if (options.data?.name) await value.user.updateProfile({ displayName: options.data.name }); const user = mapUser(value.user); return { data: { user, session: { user, access_token: await value.user.getIdToken() } }, error: null }; } catch (error) { return resultError(error); } },
            async signOut() { try { await authInstance.signOut(); global.CMBTabSession?.clear(); return { error: null }; } catch (error) { return resultError(error); } },
            async resetPasswordForEmail(email) { try { await authInstance.sendPasswordResetEmail(email); return { data: {}, error: null }; } catch (error) { return resultError(error); } },
            async updateUser(values) { try { const user = authInstance.currentUser; if (!user) throw new Error('No authenticated user.'); if (values.password) await user.updatePassword(values.password); if (values.email) await user.updateEmail(values.email); return { data: { user: mapUser(user) }, error: null }; } catch (error) { return resultError(error); } },
            async setSession() { return { data: null, error: { code: 'firebase/session', message: 'Firebase restores sessions automatically.' } }; },
            onAuthStateChange(callback) { return { data: { subscription: { unsubscribe: authInstance.onAuthStateChanged(() => { ready.then(() => { const user = authInstance.currentUser; callback(user ? 'SIGNED_IN' : 'SIGNED_OUT', { user: mapUser(user) }); }); }) } } }; }
        };
    }

    const client = {
        from(collectionName) { return new FirestoreQueryBuilder(collectionName); },
        channel(name) {
            const listeners = [];
            const subscriptions = [];
            const channel = {
                name,
                on(_eventType, options, callback) { listeners.push({ options: options || {}, callback }); return channel; },
                subscribe() {
                    listeners.forEach(({ options, callback }) => {
                        let query = db.collection(options.table);
                        const filterMatch = String(options.filter || '').match(/^([^=]+)=eq\.(.*)$/);
                        if (filterMatch) {
                            const rawValue = decodeURIComponent(filterMatch[2]);
                            let filterValue = rawValue;
                            if (/^-?\d+(?:\.\d+)?$/.test(rawValue)) filterValue = Number(rawValue);
                            else if (rawValue === 'true') filterValue = true;
                            else if (rawValue === 'false') filterValue = false;
                            else if (rawValue === 'null') filterValue = null;
                            query = query.where(filterMatch[1], '==', filterValue);
                        }
                        let initialized = false;
                        subscriptions.push(query.onSnapshot(snapshot => {
                            if (!initialized) { initialized = true; return; }
                            snapshot.docChanges().forEach(change => {
                                const eventType = change.type === 'added' ? 'INSERT' : change.type === 'removed' ? 'DELETE' : 'UPDATE';
                                if (options.event && options.event !== '*' && options.event !== eventType) return;
                                const row = { id: change.doc.id, ...plain(change.doc.data()) };
                                callback({ eventType, new: eventType === 'DELETE' ? null : row, old: eventType === 'DELETE' ? row : null });
                            });
                        }, error => console.warn(`Firebase realtime channel ${name}:`, error)));
                    });
                    channel.unsubscribe = () => subscriptions.splice(0).forEach(stop => stop());
                    return channel;
                }
            };
            return channel;
        },
        removeChannel(channel) { channel?.unsubscribe?.(); return Promise.resolve({ data: 'ok', error: null }); },
        auth: createAuthApi(auth, authReady),
        functions: {
            async invoke(name, options = {}) { try { const fn = functions.httpsCallable(name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())); const response = await fn(options.body || {}); return { data: response.data, error: null }; } catch (error) { return resultError(error); } }
        },
        async rpc(name, parameters = {}) {
            const functionNames = { review_deposit_transaction: 'reviewDepositTransaction' };
            const callableName = functionNames[name] || name.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
            const body = name === 'review_deposit_transaction' ? {
                transactionId: parameters.p_transaction_id,
                status: parameters.p_status,
                reviewNotes: parameters.p_review_notes
            } : parameters;
            try { const response = await functions.httpsCallable(callableName)(body); return { data: response.data, error: null }; }
            catch (error) { return resultError(error); }
        },
        storage: { from(bucket) { return { upload: async (path, file) => { try { const snapshot = await storage.ref(`${bucket}/${path}`).put(file); return { data: { path: snapshot.ref.fullPath }, error: null }; } catch (error) { return resultError(error); } }, getPublicUrl(path) { return { data: { publicUrl: storage.ref(`${bucket}/${path}`).toString() } }; } }; } }
    };

    global.firebaseApp = app;
    global.firebaseDb = db;
    global.firebaseAuth = auth;
    global.firebaseClient = client;
    global.firebaseReady = authReady.then(() => client);
    global.supabase = { createClient: (_url, _key, options = {}) => {
        if (options?.auth?.persistSession === false) {
            return { ...client, auth: {
                ...client.auth,
                async signUp({ email, password, options: signUpOptions = {} }) {
                    try {
                        const response = await functions.httpsCallable('createManagedUser')({
                            email,
                            password,
                            name: signUpOptions.data?.name,
                            userType: signUpOptions.data?.user_type,
                            organizationId: signUpOptions.data?.organization_id,
                            staffId: signUpOptions.data?.staff_id
                        });
                        const user = { id: response.data.uid, uid: response.data.uid, email: response.data.email, user_metadata: signUpOptions.data || {} };
                        return { data: { user, session: null }, error: null };
                    } catch (error) {
                        return resultError(error);
                    }
                }
            } };
        }
        return client;
    } };
    global.supabaseClient = client;
    global.supabaseReady = global.firebaseReady;
})(window);
