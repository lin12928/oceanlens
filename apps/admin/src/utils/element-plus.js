/**
 * Element Plus 精确子路径按需注册与消息工具出口：
 * 绕开 element-plus/es/index.mjs 桶文件，只打包本工程实际用到的 30 个组件模块，
 * 避免未使用的 90+ 组件打入构建产物，显著减小包体并消除大单包拆分风险。
 */
import ElAlert from 'element-plus/es/components/alert/index.mjs'
import ElBreadcrumb from 'element-plus/es/components/breadcrumb/index.mjs'
import ElButton from 'element-plus/es/components/button/index.mjs'
import ElCheckbox from 'element-plus/es/components/checkbox/index.mjs'
import ElCol from 'element-plus/es/components/col/index.mjs'
import ElConfigProvider from 'element-plus/es/components/config-provider/index.mjs'
import ElDatePicker from 'element-plus/es/components/date-picker/index.mjs'
import ElDescriptions from 'element-plus/es/components/descriptions/index.mjs'
import ElDialog from 'element-plus/es/components/dialog/index.mjs'
import ElDrawer from 'element-plus/es/components/drawer/index.mjs'
import ElDropdown from 'element-plus/es/components/dropdown/index.mjs'
import ElForm from 'element-plus/es/components/form/index.mjs'
import ElIcon from 'element-plus/es/components/icon/index.mjs'
import ElImage from 'element-plus/es/components/image/index.mjs'
import ElInput from 'element-plus/es/components/input/index.mjs'
import ElInputNumber from 'element-plus/es/components/input-number/index.mjs'
import ElLoading from 'element-plus/es/components/loading/index.mjs'
import ElMenu from 'element-plus/es/components/menu/index.mjs'
import ElMessage from 'element-plus/es/components/message/index.mjs'
import ElMessageBox from 'element-plus/es/components/message-box/index.mjs'
import ElPagination from 'element-plus/es/components/pagination/index.mjs'
import ElProgress from 'element-plus/es/components/progress/index.mjs'
import ElRadio from 'element-plus/es/components/radio/index.mjs'
import ElRow from 'element-plus/es/components/row/index.mjs'
import ElSelect from 'element-plus/es/components/select/index.mjs'
import ElSwitch from 'element-plus/es/components/switch/index.mjs'
import ElTable from 'element-plus/es/components/table/index.mjs'
import ElTabs from 'element-plus/es/components/tabs/index.mjs'
import ElTag from 'element-plus/es/components/tag/index.mjs'
import ElTooltip from 'element-plus/es/components/tooltip/index.mjs'

const ELEMENT_PLUGINS = [
  ElAlert,
  ElBreadcrumb,
  ElButton,
  ElCheckbox,
  ElCol,
  ElConfigProvider,
  ElDatePicker,
  ElDescriptions,
  ElDialog,
  ElDrawer,
  ElDropdown,
  ElForm,
  ElIcon,
  ElImage,
  ElInput,
  ElInputNumber,
  ElLoading,
  ElMenu,
  ElPagination,
  ElProgress,
  ElRadio,
  ElRow,
  ElSelect,
  ElSwitch,
  ElTable,
  ElTabs,
  ElTag,
  ElTooltip
]

export function registerElementPlus(app) {
  for (const plugin of ELEMENT_PLUGINS) {
    app.use(plugin)
  }
}

export { ElMessage, ElMessageBox }
