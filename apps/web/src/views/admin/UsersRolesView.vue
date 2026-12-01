<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>{{ pageTitle }}</h1>
        <p>{{ pageSubtitle }}</p>
      </div>
      <div class="actions">
        <button
          v-if="auth.can('user:manage')"
          class="solid"
          type="button"
          data-testid="btn-open-create-user"
          @click="openCreateDrawer"
        >
          + 开通新账号
        </button>
      </div>
    </div>

    <div class="sub-tabs">
      <button type="button" :class="{on: tab === 'users'}" @click="tab = 'users'">
        用户账号 ({{ users.length }})
      </button>
      <button type="button" :class="{on: tab === 'roles'}" @click="tab = 'roles'">
        岗位权限矩阵 ({{ roles.length }})
      </button>
      <button
        v-if="auth.can('audit:read')"
        type="button"
        :class="{on: tab === 'audit'}"
        @click="switchToAudit"
      >
        登录与操作审计 ({{ auditLogs.length }})
      </button>
    </div>

    <!-- Tab 1: 用户账号 -->
    <div v-if="tab === 'users'" class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>姓名 & 邮箱</th>
            <th>所属机构</th>
            <th>岗位 & 数据范围</th>
            <th>安全状态</th>
            <th>最近登录</th>
            <th>状态</th>
            <th v-if="auth.can('user:manage')">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in users" :key="u.id">
            <td>
              <strong>{{ u.displayName }}</strong>
              <div class="mono hint">{{ u.email }}</div>
            </td>
            <td>
              <strong>{{ u.orgName }}</strong>
              <div class="hint">{{ u.side.toUpperCase() }}</div>
            </td>
            <td>
              <span class="badge">{{ u.roleName }}</span>
              <div class="hint">
                范围：{{ scopeLabel(u.dataScope) }}
                <span v-if="u.canViewInternalPrice"> · 可见内部价</span>
              </div>
            </td>
            <td>
              <span class="badge" :class="u.totpEnabled ? 'teal' : ''">
                {{ u.totpEnabled ? '2FA 已开' : '2FA 未开' }}
              </span>
              <span v-if="u.mustChangePassword" class="badge amber" style="margin-left: 4px">待改密</span>
            </td>
            <td class="mono hint">{{ u.lastLoginAt || '从未登录' }}</td>
            <td>
              <span class="badge" :class="u.status === 'active' ? 'teal' : 'danger'">
                {{ u.status === 'active' ? '正常' : '已停用' }}
              </span>
            </td>
            <td v-if="auth.can('user:manage')">
              <div class="actions">
                <button class="ghost" type="button" @click="openEdit(u)">编辑岗位</button>
                <button class="ghost" type="button" @click="doResetPassword(u)">重置密码</button>
                <button v-if="u.totpEnabled" class="ghost" type="button" @click="doReset2fa(u)">重置2FA</button>
                <button
                  v-if="u.id !== auth.user?.id"
                  class="ghost"
                  :class="{danger: u.status === 'active'}"
                  type="button"
                  @click="toggleStatus(u)"
                >
                  {{ u.status === 'active' ? '停用' : '启用' }}
                </button>
              </div>
            </td>
          </tr>
          <tr v-if="!users.length">
            <td colspan="7" class="empty">暂无用户数据</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Tab 2: 岗位权限矩阵 -->
    <div v-else-if="tab === 'roles'" class="list-stack">
      <div v-for="r in roles" :key="r.code" class="card-panel">
        <div class="row-top">
          <div>
            <strong>{{ r.name }}</strong>
            <span class="mono hint" style="margin-left: 8px">{{ r.code }}</span>
            <div class="hint">{{ r.description }}</div>
          </div>
          <div class="actions">
            <span class="badge">{{ r.side.toUpperCase() }}</span>
            <span class="badge" :class="r.canViewInternalPrice ? 'amber' : 'teal'">
              {{ r.canViewInternalPrice ? '可见内部价/UF' : '仅对客价/无裸价' }}
            </span>
            <span class="badge">默认范围：{{ scopeLabel(r.defaultDataScope) }}</span>
          </div>
        </div>
        <div class="chips" style="margin-top: 10px">
          <span v-for="p in r.permissions" :key="p" class="chip mono">{{ p }}</span>
        </div>
      </div>
    </div>

    <!-- Tab 3: 审计日志 -->
    <div v-else class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>时间</th>
            <th>操作人</th>
            <th>业务边 / 岗位</th>
            <th>动作</th>
            <th>目标</th>
            <th>详情</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="log in auditLogs" :key="log.id">
            <td class="mono hint">{{ log.createdAt }}</td>
            <td class="mono">{{ log.actorEmail || 'anonymous' }}</td>
            <td>{{ log.actorSide }} · {{ log.actorRole || '-' }}</td>
            <td><span class="badge">{{ log.action }}</span></td>
            <td class="mono hint">{{ log.targetType }} / {{ log.targetId }}</td>
            <td>{{ log.detail }}</td>
          </tr>
          <tr v-if="!auditLogs.length">
            <td colspan="6" class="empty">暂无审计记录</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 一次性初始密码展示框 -->
    <div v-if="issuedCredential" class="sheet-backdrop" @click="issuedCredential = null"></div>
    <aside v-if="issuedCredential" class="sheet">
      <h2>一次性初始密码（请立即转交用户）</h2>
      <p class="hint">出于安全考虑，系统不保存明文密码，关闭后将无法再次查看。用户首次登录后必须立即修改密码。</p>
      <div class="cred-box mono">
        <div>邮箱：<strong>{{ issuedCredential.email }}</strong></div>
        <div style="margin-top: 6px">临时密码：<strong data-testid="temp-password">{{ issuedCredential.tempPassword }}</strong></div>
      </div>
      <div class="sheet-actions">
        <button class="solid" type="button" @click="issuedCredential = null">我已安全记录</button>
      </div>
    </aside>

    <!-- 开通新账号抽屉 -->
    <div v-if="createOpen" class="sheet-backdrop" @click="createOpen = false"></div>
    <aside v-if="createOpen" class="sheet">
      <h2>开通新账号</h2>
      <p class="hint">每人严格绑定单一机构与单一业务边岗位；托管行、终端客户和 IB 不开通登录账号。</p>

      <label class="field" style="margin-top: 12px">
        <span>姓名</span>
        <el-input v-model="createForm.displayName" placeholder="如：David PM" data-testid="input-new-name" />
      </label>

      <label class="field">
        <span>工作邮箱</span>
        <el-input v-model="createForm.email" placeholder="david@institution.com" data-testid="input-new-email" />
      </label>

      <label v-if="auth.user?.side === 'desk'" class="field">
        <span>归属机构</span>
        <el-select v-model="createForm.orgId" style="width: 100%" @change="syncCreateRole">
          <el-option
            v-for="o in loginableOrgs"
            :key="o.id"
            :label="`${o.name} (${o.roleType.toUpperCase()})`"
            :value="o.id"
          />
        </el-select>
      </label>

      <label class="field">
        <span>分配岗位</span>
        <el-select v-model="createForm.roleCode" style="width: 100%">
          <el-option v-for="r in createRolesForOrg" :key="r.code" :label="`${r.name} (${r.code})`" :value="r.code" />
        </el-select>
      </label>

      <label v-if="createForm.roleCode === 'desk_sales'" class="field">
        <span>覆盖买方机构（仅覆盖销售可见）</span>
        <el-select v-model="createForm.coveredOrgIds" multiple style="width: 100%">
          <el-option v-for="b in saas.buyerOrgs" :key="b.id" :label="b.name" :value="b.id" />
        </el-select>
      </label>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="createOpen = false">取消</button>
        <button class="solid" type="button" data-testid="btn-submit-create-user" @click="submitCreate">
          创建并生成初始密码
        </button>
      </div>
    </aside>

    <!-- 编辑岗位抽屉 -->
    <div v-if="editTarget" class="sheet-backdrop" @click="editTarget = null"></div>
    <aside v-if="editTarget" class="sheet">
      <h2>调整岗位与数据范围 · {{ editTarget.displayName }}</h2>
      <p class="hint">修改岗位后系统会自动吊销该账号的旧登录会话，要求其重新登录以生效新权限。</p>

      <label class="field" style="margin-top: 12px">
        <span>岗位</span>
        <el-select v-model="editForm.roleCode" style="width: 100%">
          <el-option
            v-for="r in roles.filter((item) => item.side === editTarget?.side)"
            :key="r.code"
            :label="`${r.name} (${r.code})`"
            :value="r.code"
          />
        </el-select>
      </label>

      <label class="field">
        <span>数据范围</span>
        <el-select v-model="editForm.dataScope" style="width: 100%">
          <el-option label="仅自己负责的客户 (self)" value="self" />
          <el-option label="所覆盖买方机构 (covered_orgs)" value="covered_orgs" />
          <el-option label="本机构全量 (org)" value="org" />
          <el-option v-if="editTarget.side === 'desk'" label="全平台全量 (all)" value="all" />
        </el-select>
      </label>

      <label v-if="editForm.dataScope === 'covered_orgs'" class="field">
        <span>覆盖买方机构</span>
        <el-select v-model="editForm.coveredOrgIds" multiple style="width: 100%">
          <el-option v-for="b in saas.buyerOrgs" :key="b.id" :label="b.name" :value="b.id" />
        </el-select>
      </label>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="editTarget = null">取消</button>
        <button class="solid" type="button" @click="submitEdit">保存变更</button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, onMounted, reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import type {AuditLogRecord, DataScope, RoleCode, RoleDef, UserRecord} from '@ec-desk/shared';
import {api} from '@/api/client';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const saas = useSaasStore();

const tab = ref<'users' | 'roles' | 'audit'>('users');
const users = ref<UserRecord[]>([]);
const roles = ref<RoleDef[]>([]);
const auditLogs = ref<AuditLogRecord[]>([]);

const createOpen = ref(false);
const issuedCredential = ref<{email: string; tempPassword: string} | null>(null);
const createForm = reactive({
  displayName: '',
  email: '',
  orgId: '',
  roleCode: '' as RoleCode,
  coveredOrgIds: [] as string[],
});

const editTarget = ref<UserRecord | null>(null);
const editForm = reactive({
  roleCode: '' as RoleCode,
  dataScope: 'org' as DataScope,
  coveredOrgIds: [] as string[],
});

const pageTitle = computed(() => {
  if (auth.user?.side === 'desk') return '全平台用户、岗位权限与审计日志';
  return `本机构用户与岗位管理（${auth.user?.orgName || ''}）`;
});

const pageSubtitle = computed(() => {
  if (auth.user?.side === 'desk') {
    return '平台管理员可为买方、分销台、发行商三边机构开通账号、分配岗位、强制下线及追溯操作审计日志。';
  }
  return '机构管理员仅可管理本机构下属账号与岗位，不可跨机构操作，也不可开启分销台未授权的产品白名单。';
});

const loginableOrgs = computed(() =>
  saas.orgs.filter((o) => o.roleType === 'buyer' || o.roleType === 'desk' || o.roleType === 'issuer'),
);

const createRolesForOrg = computed(() => {
  const org = loginableOrgs.value.find((o) => o.id === createForm.orgId);
  const side = org?.roleType || auth.user?.side;
  return roles.value.filter((r) => r.side === side);
});

function scopeLabel(scope: DataScope) {
  return {self: '仅本人客户', covered_orgs: '覆盖买方机构', org: '本机构全量', all: '全平台'}[scope];
}

async function loadData() {
  const tasks: Promise<unknown>[] = [];
  if (auth.canAny(['user:read', 'user:manage'])) {
    tasks.push(
      api.listUsers().then((list) => {
        users.value = list;
      }),
      api.listRoles().then((list) => {
        roles.value = list;
      }),
    );
  }
  if (auth.can('audit:read')) {
    tasks.push(
      api.listAuditLogs(100).then((list) => {
        auditLogs.value = list;
      }),
    );
  }
  await Promise.all(tasks);
}

async function switchToAudit() {
  tab.value = 'audit';
  if (auth.can('audit:read')) {
    auditLogs.value = await api.listAuditLogs(100);
  }
}

function syncCreateRole() {
  const first = createRolesForOrg.value[0];
  if (first) createForm.roleCode = first.code;
}

function openCreateDrawer() {
  createForm.displayName = '';
  createForm.email = '';
  createForm.orgId = auth.user?.orgId || loginableOrgs.value[0]?.id || '';
  createForm.coveredOrgIds = [];
  syncCreateRole();
  createOpen.value = true;
}

async function submitCreate() {
  try {
    const res = await api.createUser({
      displayName: createForm.displayName,
      email: createForm.email,
      orgId: createForm.orgId,
      roleCode: createForm.roleCode,
      coveredOrgIds: createForm.coveredOrgIds,
    });
    createOpen.value = false;
    issuedCredential.value = {email: res.user.email, tempPassword: res.tempPassword};
    await loadData();
    ElMessage.success(`已为 ${res.user.displayName} 开通账号`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '开户失败');
  }
}

function openEdit(u: UserRecord) {
  editTarget.value = u;
  editForm.roleCode = u.roleCode;
  editForm.dataScope = u.dataScope;
  editForm.coveredOrgIds = [...(u.coveredOrgIds || [])];
}

async function submitEdit() {
  if (!editTarget.value) return;
  try {
    await api.updateUser(editTarget.value.id, {
      roleCode: editForm.roleCode,
      dataScope: editForm.dataScope,
      coveredOrgIds: editForm.coveredOrgIds,
    });
    editTarget.value = null;
    await loadData();
    ElMessage.success('岗位已更新并吊销旧会话');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新失败');
  }
}

async function toggleStatus(u: UserRecord) {
  try {
    const next = u.status === 'active' ? 'disabled' : 'active';
    await api.updateUser(u.id, {status: next});
    await loadData();
    ElMessage.success(next === 'disabled' ? '已停用该账号并秒级踢下线' : '已重新启用该账号');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

async function doResetPassword(u: UserRecord) {
  try {
    const res = await api.resetUserPassword(u.id);
    issuedCredential.value = {email: u.email, tempPassword: res.tempPassword};
    await loadData();
    ElMessage.success('已重置临时密码并强制下线');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '重置失败');
  }
}

async function doReset2fa(u: UserRecord) {
  try {
    await api.resetUserTotp(u.id);
    await loadData();
    ElMessage.success('已重置该用户的 2FA 绑定');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '重置失败');
  }
}

onMounted(() => {
  loadData().catch((err) => {
    ElMessage.error(err instanceof Error ? err.message : '加载用户数据失败');
  });
});
</script>

<style scoped>
.cred-box {
  margin-top: 14px;
  padding: 14px;
  border-radius: 10px;
  background: #1c1915;
  color: #f6f1e8;
  font-size: 13.5px;
}
</style>
